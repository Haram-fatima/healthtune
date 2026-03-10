import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';

interface ZoomAccessTokenResponse {
  access_token: string;
  expires_in: number;
  token_type: string;
}

interface ZoomMeetingResponse {
  id: number;
  join_url: string;
  start_url: string;
}

@Injectable()
export class ZoomHelper {
  private accessToken: string | null = null;
  private accessTokenExpiresAt: number | null = null;

  constructor(private readonly configService: ConfigService) {}

  private hasValidToken(): boolean {
    if (!this.accessToken || !this.accessTokenExpiresAt) {
      return false;
    }
    return Date.now() < this.accessTokenExpiresAt;
  }

  async getAccessToken(): Promise<string> {
    if (this.hasValidToken()) {
      return this.accessToken;
    }

    const accountId = this.configService.get<string>('creds.zoomAccountId');
    const clientId = this.configService.get<string>('creds.zoomClientId');
    const clientSecret = this.configService.get<string>('creds.zoomClientSecret');

    const auth = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');

    const response = await axios.post<ZoomAccessTokenResponse>(
      'https://zoom.us/oauth/token',
      null,
      {
        params: {
          grant_type: 'account_credentials',
          account_id: accountId,
        },
        headers: {
          Authorization: `Basic ${auth}`,
        },
      },
    );

    const { access_token, expires_in } = response.data;
    this.accessToken = access_token;
    this.accessTokenExpiresAt = Date.now() + (expires_in - 60) * 1000;

    return access_token;
  }

  async createMeeting(payload: {
    topic: string;
    startTime: string;
    duration: number;
    timezone: string;
  }): Promise<ZoomMeetingResponse> {
    const accessToken = await this.getAccessToken();

    const response = await axios.post<ZoomMeetingResponse>(
      'https://api.zoom.us/v2/users/me/meetings',
      {
        topic: payload.topic,
        type: 2,
        start_time: payload.startTime,
        duration: payload.duration,
        timezone: payload.timezone,
        settings: {
          waiting_room: true,
          join_before_host: false,
        },
      },
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
      },
    );

    return response.data;
  }
}
