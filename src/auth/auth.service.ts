import { ClerkClient } from '@clerk/backend';
import { User } from '@entities';
import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ApiMessageData } from '@types';
import { SuccessResponseMessages } from '@messages';

@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @Inject('ClerkClient')
    private readonly clerkClient: ClerkClient,
  ) { }

  async generateToken(userId: number) {
    try {
      const fetchedUser = await this.userRepository.findOne({ where: { id: userId } });
      if (!fetchedUser) throw new NotFoundException(`User not found with clerkId: ${userId}`);

      const clerkUserId = fetchedUser.clerkUserId;
      const sessions = await this.clerkClient.sessions.getSessionList({ userId: clerkUserId });

      let sessionId = null;
      for (const session of sessions.data) {
        if (session.status !== 'removed') {
          sessionId = session.id;
          break;
        }
      }

      // If no active session is found, generate a new token
      if (!sessionId) {
        const token = await this.clerkClient.signInTokens.createSignInToken({ userId: clerkUserId, expiresInSeconds: 220000 });
        return { token };
      }
      try {
        // Fetch the token for the existing session
        const token = await this.clerkClient.sessions.getToken(sessionId, 'Standard');
        return { token };
      } catch (err) {
        // Session exists but can't fetch token (e.g., expired), fallback to generating new token
        console.warn('Failed to fetch token from existing session, generating new token.');
        const token = await this.clerkClient.signInTokens.createSignInToken({ userId: clerkUserId, expiresInSeconds: 220000 });
        return { token };
      }

    } catch (error) {
      throw new Error(`Failed to generate token: ${error}`);
    }
  }

  async getInvitationPublicOrganizationData(ticketOrUrl: string): Promise<ApiMessageData> {
    const ticket = this.extractTicket(ticketOrUrl);
    if (!ticket) throw new BadRequestException('Invalid invite URL/ticket: ticket missing');

    const parsedTicketData = this.parseTicketPayload(ticket);
    if (!parsedTicketData.organizationId) {
      throw new BadRequestException('Invalid invite ticket payload: missing organizationId');
    }

    try {
      const org = await this.clerkClient.organizations.getOrganization({
        organizationId: parsedTicketData.organizationId,
      });

      return {
        message: SuccessResponseMessages.successGeneral,
        data: {
          invitationId: parsedTicketData.invitationId,
          organizationId: org.id,
          publicOrganizationData: {
            id: org.id,
            name: org.name,
            slug: org.slug,
            hasImage: org.hasImage,
            imageUrl: org.imageUrl || null,
          },
        },
      };
    } catch (err) {
      console.error(`[ORG-DATA] getOrganization failed for orgId=${parsedTicketData.organizationId}: ${err?.message}`);
      throw new BadRequestException('Could not resolve organization data for this invitation');
    }
  }

  private extractTicket(ticketOrUrl: string): string | null {
    if (!ticketOrUrl) return null;
    if (ticketOrUrl.includes('://')) {
      try {
        const parsed = new URL(ticketOrUrl);
        return parsed.searchParams.get('ticket');
      } catch {
        return null;
      }
    }
    return ticketOrUrl;
  }

  private parseTicketPayload(ticket: string): { organizationId: string | null; invitationId: string | null } {
    try {
      const jwtParts = ticket.split('.');
      if (jwtParts.length < 2) return { organizationId: null, invitationId: null };

      const payload = JSON.parse(Buffer.from(jwtParts[1], 'base64url').toString('utf8')) as {
        oid?: string;
        organization_id?: string;
        sid?: string;
        invitation_id?: string;
      };

      return {
        organizationId: payload.oid || payload.organization_id || null,
        invitationId: payload.sid || payload.invitation_id || null,
      };
    } catch {
      return { organizationId: null, invitationId: null };
    }
  }
}
