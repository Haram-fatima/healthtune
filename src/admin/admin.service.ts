import { Admin, Organization, Plan, UserPlan, UserPlanUsage, SubscriptionHistory, PlanFeature, PlanFeatureProperty, User, SessionFeedback, Session, OrganizationBillingConfig, OrganizationInvoice } from '@entities';
import { SubscriberType } from 'src/user/entity/user-plan.entity';
import { adminErrorMessages, SuccessResponseMessages } from '@messages';
import { BadRequestException, Injectable, NotFoundException, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ApiMessageData, ApiMessageDataPagination, SubscriptionStatusEnum, PaymentMethodEnum, PlanTypeEnum, OrganizationInvoiceStatusEnum, SessionStatusEnum } from '@types';
import { Repository, Not, Between, LessThanOrEqual, MoreThan, ILike } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { AdminLoginDto, CreatePlanDto, UpdatePlanDto, PaginationQueryDto, OrganizationQueryDto, UpdateOrganizationBillingConfigDto, GenerateOrganizationInvoiceDto, OrganizationInvoiceFilterDto, UpdateOrganizationInvoiceDto, OrganizationSessionUsageQueryDto, MonthlyBillingSummaryDto } from '@dtos';
import { EncryptionService } from 'src/common/encryption/encryption.service';
import { StripeHelper } from '@helpers/stripe.helper';
import Stripe from 'stripe';

@Injectable()
export class AdminService {
  private readonly logger = new Logger(AdminService.name);

  constructor(
    @InjectRepository(Admin)
    private readonly adminRepository: Repository<Admin>,
    @InjectRepository(Organization)
    private readonly organizationRepository: Repository<Organization>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(Plan)
    private readonly planRepository: Repository<Plan>,
    @InjectRepository(UserPlan)
    private readonly userPlanRepository: Repository<UserPlan>,
    @InjectRepository(UserPlanUsage)
    private readonly userPlanUsageRepository: Repository<UserPlanUsage>,
    @InjectRepository(SubscriptionHistory)
    private readonly subscriptionHistoryRepository: Repository<SubscriptionHistory>,
    @InjectRepository(PlanFeature)
    private readonly featureRepository: Repository<PlanFeature>,
    @InjectRepository(PlanFeatureProperty)
    private readonly featurePropertyRepository: Repository<PlanFeatureProperty>,
    @InjectRepository(SessionFeedback)
    private readonly sessionFeedbackRepository: Repository<SessionFeedback>,
    @InjectRepository(Session)
    private readonly sessionRepository: Repository<Session>,
    @InjectRepository(OrganizationBillingConfig)
    private readonly orgBillingConfigRepository: Repository<OrganizationBillingConfig>,
    @InjectRepository(OrganizationInvoice)
    private readonly orgInvoiceRepository: Repository<OrganizationInvoice>,
    private jwtService: JwtService,
    private configService: ConfigService,
    private readonly encryptionService: EncryptionService,
    private readonly stripeHelper: StripeHelper,
  ) {}

  
  async login(loginDto: AdminLoginDto): Promise<ApiMessageData> {
    const { email, password } = loginDto;

    if (!password) throw new BadRequestException('Password is required for local login');

    const admin = await this.adminRepository.createQueryBuilder('user').select(['user.id', 'user.firstName', 'user.lastName', 'user.password', 'user.email', 'user.isVerified', 'user.isActive']).where('user.email = :email', { email }).getOne();

    if (!admin) throw new BadRequestException(adminErrorMessages.invalidEmail);

    const passwordMatches = await bcrypt.compare(password, admin.password);
    if (!passwordMatches) throw new BadRequestException(adminErrorMessages.invalidPassword);

    const atSecret = this.configService.get<string>('jwt.accessTokenKey');
    const atExpiry = this.configService.get<string>('jwt.accessExpiry');
    const access_token = await this.jwtService.signAsync({ id: admin.id }, { secret: atSecret, expiresIn: atExpiry });

    const responseData = {
      id: admin.id,
      firstName: admin.firstName,
      lastName: admin.lastName,
      email: admin.email,
      isActive: admin.isActive,
      isVerified: admin.isVerified,
      access_token,
    };

    return {
      message: SuccessResponseMessages.successGeneral,
      data: responseData,
    };
  }

  // Organization Subscription Management Methods
  async getAllOrganizations(queryParams: OrganizationQueryDto): Promise<ApiMessageDataPagination> {
    const { page = 1, limit = 10, country, state, city } = queryParams;

    let query = this.organizationRepository.createQueryBuilder('org')
      .leftJoinAndSelect('org.userPlan', 'userPlan')
      .leftJoinAndSelect('userPlan.plan', 'plan')
      .leftJoinAndSelect('userPlan.usage', 'usage');

    let hasFilter = false;

    if (country) {
      query = query.where('org.country = :country', { country });
      hasFilter = true;
    }

    if (state) {
      query = hasFilter
        ? query.andWhere('org.state = :state', { state })
        : query.where('org.state = :state', { state });
      hasFilter = true;
    }

    if (city) {
      query = hasFilter
        ? query.andWhere('org.city = :city', { city })
        : query.where('org.city = :city', { city });
    }

    // Add pagination
    query = query.orderBy('org.createdAt', 'DESC')
      .take(limit)
      .skip((page - 1) * limit);

    const [organizations, total] = await query.getManyAndCount();

    const organizationIds = organizations.map((org) => org.id);
    const sessionsCountByOrganizationId = new Map<number, number>();

    if (organizationIds.length > 0) {
      const sessionsCountRows = await this.sessionRepository
        .createQueryBuilder('session')
        .leftJoin('session.user', 'user')
        .select('user.organizationId', 'organizationId')
        .addSelect('COUNT(session.id)', 'sessionsCount')
        .where('user.organizationId IN (:...organizationIds)', { organizationIds })
        .groupBy('user.organizationId')
        .getRawMany<{ organizationId: string; sessionsCount: string }>();

      sessionsCountRows.forEach((row) => {
        sessionsCountByOrganizationId.set(Number(row.organizationId), Number(row.sessionsCount));
      });
    }

    const organizationsWithSubscriptions = organizations.map(org => ({
      id: org.id,
      name: org.name,
      clerkOrganizationId: org.clerkOrganizationId,
      slug: org.slug,
      country: org.country,
      state: org.state,
      city: org.city,
      isActive: org.isActive,
      createdAt: org.createdAt,
      updatedAt: org.updatedAt,
      sessionsCount: sessionsCountByOrganizationId.get(org.id) || 0,
      subscription: org.userPlan
        ? {
            id: org.userPlan.id,
            planId: org.userPlan.planId,
            plan: org.userPlan.plan,
            isActive: org.userPlan.isSubscriptionActive,
            startDate: org.userPlan.startDate,
            endDate: org.userPlan.endDate,
            usageCount: org.userPlan.usage?.length || 0,
            createdAt: org.userPlan.createdAt
          }
        : null
    }));

    const lastPage = Math.ceil(total / limit);

    return {
      message: SuccessResponseMessages.successGeneral,
      data: organizationsWithSubscriptions,
      page,
      lastPage,
      total
    };
  }

  async assignPlanToOrganization(organizationId: number, planId: number): Promise<ApiMessageData> {
    // Validate organization exists
    const organization = await this.organizationRepository.findOne({
      where: { id: organizationId }
    });
    if (!organization) {
      throw new NotFoundException('Organization not found');
    }

    // Validate plan exists
    const plan = await this.planRepository.findOne({
      where: { id: planId },
      relations: ['features']
    });
    if (!plan) {
      throw new NotFoundException('Plan not found');
    }

    // Find existing subscription or create new one
    let subscription = await this.userPlanRepository.findOne({
      where: { 
        subscriberType: SubscriberType.ORGANIZATION,
        subscriberId: organizationId 
      },
      relations: ['usage']
    });

    if (!subscription) {
      // Create new subscription for organization
      subscription = this.userPlanRepository.create({
        subscriberType: SubscriberType.ORGANIZATION,
        subscriberId: organizationId,
        userId: null, // Organizations don't have userId
        planId: plan.id,
        plan: plan,
        startDate: new Date(),
        endDate: this.calculateEndDate(plan.planType),
        resetDate: this.calculateEndDate(plan.planType),
        isSubscriptionActive: true,
      });
    } else {
      // Update existing subscription
      subscription.planId = plan.id;
      subscription.plan = plan;
      subscription.startDate = new Date();
      subscription.endDate = this.calculateEndDate(plan.planType);
      subscription.resetDate = this.calculateEndDate(plan.planType);
      subscription.isSubscriptionActive = true;

      // Remove old usage records
      if (subscription.usage?.length > 0) {
        await this.userPlanUsageRepository.remove(subscription.usage);
      }
    }

    // Create usage records BEFORE saving subscription
    subscription.usage = [];
    for (const feature of plan.features) {
      const usage = this.userPlanUsageRepository.create({
        planFeatureProperty: feature,
        planFeaturePropertyId: feature.id,
        usageCount: 0, // Start at 0 and increment as features are used
      });
      subscription.usage.push(usage);
    }

    // Save subscription with usage records in one operation
    const savedSubscription = await this.userPlanRepository.save(subscription);

    // Update organization reference
    organization.userPlanId = savedSubscription.id;
    await this.organizationRepository.save(organization);

    // Record in subscription history
    await this.subscriptionHistoryRepository.save({
      subscriberType: SubscriberType.ORGANIZATION,
      subscriberId: organizationId,
      organization,
      organizationId,
      plan,
      planId,
      subscriptionDate: new Date(),
      endDate: this.calculateEndDate(plan.planType),
      isActive: true,
      status: SubscriptionStatusEnum.SUBSCRIBED,
      paymentMethod: PaymentMethodEnum.ADMIN_ASSIGNED,
      amountPaid: 0, // Admin assigned, no payment
      transactionId: `admin_assign_${Date.now()}`,
    });

    return {
      message: 'Plan assigned to organization successfully',
      data: {
        organization: {
          id: organization.id,
          name: organization.name,
        },
        plan: {
          id: plan.id,
          name: plan.name,
          price: plan.price,
        },
        subscription: {
          id: subscription.id,
          isActive: subscription.isSubscriptionActive,
          startDate: subscription.startDate,
          endDate: subscription.endDate,
        }
      },
    };
  }

  async getOrganizationSubscription(organizationId: number): Promise<ApiMessageData> {
    const organization = await this.organizationRepository.findOne({
      where: { id: organizationId }
    });
    if (!organization) {
      throw new NotFoundException('Organization not found');
    }

    const subscription = await this.userPlanRepository.findOne({
      where: {
        subscriberType: SubscriberType.ORGANIZATION,
        subscriberId: organizationId
      },
      relations: [
        'plan',
        'usage',
        'usage.planFeatureProperty',
        'usage.planFeatureProperty.feature'
      ]
    });

    if (!subscription) {
      return {
        message: 'No subscription found for this organization',
        data: null
      };
    }

    // Format usage with feature names
    const formattedUsage = subscription.usage?.map(u => ({
      id: u.id,
      planFeaturePropertyId: u.planFeaturePropertyId,
      featureName: u.planFeatureProperty?.feature?.name || 'Unknown',
      usageCount: u.usageCount ?? 0,
      updatedAt: u.updatedAt,
      createdAt: u.createdAt,
      properties: u.planFeatureProperty?.properties || {}
    })) || [];

    return {
      message: SuccessResponseMessages.successGeneral,
      data: {
        id: subscription.id,
        planName: subscription.plan?.name,
        isSubscriptionActive: subscription.isSubscriptionActive,
        startDate: subscription.startDate,
        endDate: subscription.endDate,
        usage: formattedUsage,
        features: subscription.plan?.features || []
      }
    };
  }

  async getOrganizationSubscriptionHistory(organizationId: number): Promise<ApiMessageData> {
    const organization = await this.organizationRepository.findOne({
      where: { id: organizationId }
    });
    if (!organization) {
      throw new NotFoundException('Organization not found');
    }

    const history = await this.subscriptionHistoryRepository.find({
      where: {
        subscriberType: SubscriberType.ORGANIZATION,
        subscriberId: organizationId
      },
      relations: ['plan'],
      order: { subscriptionDate: 'DESC' }
    });

    return {
      message: SuccessResponseMessages.successGeneral,
      data: history
    };
  }

  async getOrganizationDetails(organizationId: number): Promise<ApiMessageData> {
    const organization = await this.organizationRepository.findOne({
      where: { id: organizationId },
      relations: [
        'userPlan',
        'userPlan.plan',
        'userPlan.usage',
        'userPlan.usage.planFeatureProperty',
        'userPlan.usage.planFeatureProperty.feature',
        'users',
        'users.role'
      ]
    });

    if (!organization) {
      throw new NotFoundException('Organization not found');
    }

    // Format usage data with feature details
    const usageDetails = organization.userPlan?.usage?.map(u => ({
      featureName: u.planFeatureProperty?.feature?.name || 'Unknown',
      displayName: u.planFeatureProperty?.displayName || 'Unknown',
      usageCount: u.usageCount ?? 0,
      isUnlimited: u.planFeatureProperty?.properties?.isUnlimited ?? false,
      limit: u.planFeatureProperty?.properties?.limit ?? null,
      limitType: u.planFeatureProperty?.properties?.limitType ?? null,
    })) || [];

    const members = (organization.users || []).map((member) => {
      const fullName = `${member.firstName || ''} ${member.lastName || ''}`.trim();
      return {
        id: member.id,
        name: fullName || member.username || member.email,
        email: member.email,
        imageUrl: member.imageUrl || null,
        orgRole: member.role?.name || member.role?.key || null,
        dateJoined: member.createdAt,
      };
    });

    return {
      message: SuccessResponseMessages.successGeneral,
      data: {
        id: organization.id,
        name: organization.name,
        slug: organization.slug,
        imageUrl: organization.imageUrl,
        clerkOrganizationId: organization.clerkOrganizationId,
        country: organization.country,
        state: organization.state,
        city: organization.city,
        defaultRole: organization.defaultRole,
        publicMetadata: organization.publicMetadata,
        privateMetadata: organization.privateMetadata,
        isActive: organization.isActive,
        createdAt: organization.createdAt,
        updatedAt: organization.updatedAt,
        members,
        subscription: organization.userPlan ? {
          id: organization.userPlan.id,
          planId: organization.userPlan.planId,
          plan: {
            id: organization.userPlan.plan?.id,
            name: organization.userPlan.plan?.name,
            description: organization.userPlan.plan?.description,
            price: organization.userPlan.plan?.price,
            planType: organization.userPlan.plan?.planType,
          },
          isActive: organization.userPlan.isSubscriptionActive,
          startDate: organization.userPlan.startDate,
          endDate: organization.userPlan.endDate,
          usageCount: organization.userPlan.usage?.length || 0,
          usage: usageDetails,
          createdAt: organization.userPlan.createdAt
        } : null
      }
    };
  }

  async getOrganizationSessionUsage(
    organizationId: number,
    query: OrganizationSessionUsageQueryDto,
  ): Promise<ApiMessageData> {
    const organization = await this.organizationRepository.findOne({
      where: { id: organizationId },
    });

    if (!organization) {
      throw new NotFoundException('Organization not found');
    }

    const { startDate, endDate } = this.parseMonthRange(query?.month, false);

    const sessions = await this.sessionRepository
      .createQueryBuilder('session')
      .leftJoin('session.user', 'user')
      .where('user.organizationId = :organizationId', { organizationId })
      .andWhere('session.createdAt BETWEEN :startDate AND :endDate', { startDate, endDate })
      .select([
        'session.id as id',
        'session.createdAt as "createdAt"',
        'session.status as status',
        'session.duration as duration',
        'user.id as "userId"',
        'user.firstName as "firstName"',
        'user.lastName as "lastName"',
        'user.email as "email"',
      ])
      .orderBy('session.createdAt', 'ASC')
      .getRawMany();

    const dayMap = new Map<string, number>();
    const dayCursor = new Date(startDate);
    while (dayCursor <= endDate) {
      const key = dayCursor.toISOString().slice(0, 10);
      dayMap.set(key, 0);
      dayCursor.setDate(dayCursor.getDate() + 1);
    }

    let sessionTotalDuration = 0;
    let sessionCompletedCount = 0;
    const membersUsageMap = new Map<number, {
      memberId: number;
      memberName: string;
      email: string;
      sessionCount: number;
      completedSessions: number;
      totalDuration: number;
      avgDuration: number;
    }>();

    for (const session of sessions) {
      const createdAtRaw = session.createdAt ?? session.createdat ?? session.created_at;
      const createdAt = createdAtRaw ? new Date(createdAtRaw) : null;
      if (!createdAt || Number.isNaN(createdAt.getTime())) {
        continue;
      }

      const key = createdAt.toISOString().slice(0, 10);
      dayMap.set(key, (dayMap.get(key) || 0) + 1);

      const duration = Number(session.duration || 0);
      if (!Number.isNaN(duration)) {
        sessionTotalDuration += duration;
      }

      if (session.status === SessionStatusEnum.COMPLETED) {
        sessionCompletedCount += 1;
      }

      const memberId = Number(session.userId);
      if (!Number.isNaN(memberId)) {
        const fullName = `${session.firstName || ''} ${session.lastName || ''}`.trim();
        const current = membersUsageMap.get(memberId) || {
          memberId,
          memberName: fullName || session.email || `Member ${memberId}`,
          email: session.email || '',
          sessionCount: 0,
          completedSessions: 0,
          totalDuration: 0,
          avgDuration: 0,
        };

        current.sessionCount += 1;
        current.totalDuration += duration;
        if (session.status === SessionStatusEnum.COMPLETED) {
          current.completedSessions += 1;
        }
        current.avgDuration = current.sessionCount > 0 ? current.totalDuration / current.sessionCount : 0;
        membersUsageMap.set(memberId, current);
      }
    }

    const sessionCount = sessions.length;
    const sessionDurationAvg = sessionCount > 0 ? sessionTotalDuration / sessionCount : 0;

    const graph = Array.from(dayMap.entries()).map(([name, sessionCreationCount]) => ({
      name,
      sessionCreationCount,
    }));

    return {
      message: SuccessResponseMessages.successGeneral,
      data: {
        summary: {
          sessionCount,
          sessionCompletedCount,
          sessionTotalDuration,
          sessionDurationAvg,
        },
        graph,
        membersUsage: Array.from(membersUsageMap.values()),
        period: {
          startDate,
          endDate,
        },
      },
    };
  }

  async cancelOrganizationSubscription(organizationId: number): Promise<ApiMessageData> {
    const organization = await this.organizationRepository.findOne({
      where: { id: organizationId }
    });
    if (!organization) {
      throw new NotFoundException('Organization not found');
    }

    const subscription = await this.userPlanRepository.findOne({
      where: { 
        subscriberType: SubscriberType.ORGANIZATION,
        subscriberId: organizationId 
      },
      relations: ['plan']
    });

    if (!subscription) {
      throw new NotFoundException('No active subscription found for this organization');
    }

    // Deactivate subscription
    subscription.isSubscriptionActive = false;
    await this.userPlanRepository.save(subscription);

    // Record cancellation in history
    await this.subscriptionHistoryRepository.save({
      subscriberType: SubscriberType.ORGANIZATION,
      subscriberId: organizationId,
      organization,
      organizationId,
      plan: subscription.plan,
      planId: subscription.planId,
      subscriptionDate: new Date(),
      endDate: subscription.endDate,
      isActive: false,
      status: SubscriptionStatusEnum.CANCELLED,
      paymentMethod: PaymentMethodEnum.ADMIN_ASSIGNED,
      amountPaid: 0,
      transactionId: `admin_cancel_${Date.now()}`,
    });

    return {
      message: 'Organization subscription cancelled successfully',
      data: {
        organizationId,
        subscriptionId: subscription.id,
        status: 'cancelled'
      },
    };
  }

  // Organization Billing Configuration

  async getOrganizationBillingConfig(organizationId: number): Promise<ApiMessageData> {
    const organization = await this.organizationRepository.findOne({
      where: { id: organizationId },
    });
    if (!organization) {
      throw new NotFoundException('Organization not found');
    }

    const now = new Date();
    const config = await this.orgBillingConfigRepository.findOne({
      where: [
        { organizationId, effectiveTo: null },
        {
          organizationId,
          effectiveFrom: LessThanOrEqual(now),
          effectiveTo: MoreThan(now),
        },
      ] as any,
      order: { effectiveFrom: 'DESC' },
    });

    return {
      message: SuccessResponseMessages.successGeneral,
      data: config || null,
    };
  }

  async upsertOrganizationBillingConfig(
    organizationId: number,
    dto: UpdateOrganizationBillingConfigDto,
  ): Promise<ApiMessageData> {
    const organization = await this.organizationRepository.findOne({
      where: { id: organizationId },
    });
    if (!organization) {
      throw new NotFoundException('Organization not found');
    }

    let config = await this.orgBillingConfigRepository.findOne({
      where: { organizationId },
      order: { effectiveFrom: 'DESC' },
    });

    if (!config) {
      config = this.orgBillingConfigRepository.create({
        organizationId,
        perSessionFee: dto.perSessionFee,
        currency: dto.currency || 'USD',
        notes: dto.notes || null,
      });
    } else {
      config.perSessionFee = dto.perSessionFee;
      config.currency = dto.currency || config.currency || 'USD';
      config.notes = dto.notes ?? config.notes;
    }

    const saved = await this.orgBillingConfigRepository.save(config);

    return {
      message: SuccessResponseMessages.successGeneral,
      data: saved,
    };
  }

  async getOrganizationMonthlyBillingSummary(
    organizationId: number,
    query: MonthlyBillingSummaryDto,
  ): Promise<ApiMessageData> {
    const organization = await this.organizationRepository.findOne({
      where: { id: organizationId },
    });
    if (!organization) {
      throw new NotFoundException('Organization not found');
    }

    const billingConfig = await this.orgBillingConfigRepository.findOne({
      where: { organizationId },
      order: { effectiveFrom: 'DESC' },
    });
    if (!billingConfig) {
      throw new BadRequestException('No billing configuration set for this organization');
    }

    const { startDate, endDate } = this.parseMonthRange(query?.month, true);
    const sessionsCount = await this.countOrganizationSessions(organizationId, startDate, endDate);
    const perSessionFee = Number(billingConfig.perSessionFee || 0);
    const totalAmount = sessionsCount * perSessionFee;

    const organizationPlan = await this.userPlanRepository.findOne({
      where: {
        subscriberType: SubscriberType.ORGANIZATION,
        subscriberId: organizationId,
      },
      relations: ['usage', 'usage.planFeatureProperty', 'usage.planFeatureProperty.feature'],
    });

    const sessionUsage = organizationPlan?.usage?.find(
      (item) => item.planFeatureProperty?.feature?.name === 'Session Creation'
    );
    const usageLimit = Number(sessionUsage?.planFeatureProperty?.properties?.limit || 0) || null;
    const usagePercentage = usageLimit && usageLimit > 0
      ? Math.min((sessionsCount / usageLimit) * 100, 100)
      : null;

    return {
      message: SuccessResponseMessages.successGeneral,
      data: {
        month: query?.month || startDate.toISOString().slice(0, 7),
        periodStart: startDate,
        periodEnd: endDate,
        sessionsCount,
        perSessionFee,
        currency: billingConfig.currency || 'USD',
        totalAmount,
        usageLimit,
        usagePercentage,
      },
    };
  }

  // Organization Invoices

  async generateOrganizationInvoice(
    organizationId: number,
    dto: GenerateOrganizationInvoiceDto,
  ): Promise<ApiMessageData> {
    const organization = await this.organizationRepository.findOne({
      where: { id: organizationId },
    });
    if (!organization) {
      throw new NotFoundException('Organization not found');
    }

    const billingConfig = await this.orgBillingConfigRepository.findOne({
      where: { organizationId },
      order: { effectiveFrom: 'DESC' },
    });

    if (!billingConfig) {
      throw new BadRequestException('No billing configuration set for this organization');
    }

    const { startDate, endDate } = this.parseInvoiceDateRange(dto);

    const sessionsCount = await this.countOrganizationSessions(organizationId, startDate, endDate);

    const perSessionFee = Number(billingConfig.perSessionFee);
    const totalAmount = perSessionFee * sessionsCount;
    const invoiceNumber = await this.generateInvoiceNumber(
      organizationId,
      organization.name,
      startDate.getFullYear(),
    );

    const invoice = this.orgInvoiceRepository.create({
      organizationId,
      invoiceNumber,
      periodStart: startDate,
      periodEnd: endDate,
      sessionsCount,
      perSessionFee,
      currency: billingConfig.currency || 'USD',
      totalAmount,
      status: OrganizationInvoiceStatusEnum.DRAFT,
    });

    const saved = await this.orgInvoiceRepository.save(invoice);

    return {
      message: SuccessResponseMessages.successGeneral,
      data: saved,
    };
  }

  async getOrganizationInvoices(
    organizationId: number,
    filter: OrganizationInvoiceFilterDto,
  ): Promise<ApiMessageDataPagination> {
    const organization = await this.organizationRepository.findOne({
      where: { id: organizationId },
    });
    if (!organization) {
      throw new NotFoundException('Organization not found');
    }

    const page = filter.page || 1;
    const limit = filter.limit || 10;

    const where: any = { organizationId };

    if (filter.status) {
      where.status = filter.status;
    }

    if (filter.month) {
      const { startDate, endDate } = this.parseMonthRange(filter.month, false);
      where.periodStart = Between(startDate, endDate);
    }

    if (filter.startDate && filter.endDate) {
      where.periodStart = Between(new Date(filter.startDate), new Date(filter.endDate));
    }

    const [items, total] = await this.orgInvoiceRepository.findAndCount({
      where,
      order: { generatedAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });

    const lastPage = Math.ceil(total / limit);

    return {
      message: SuccessResponseMessages.successGeneral,
      data: items,
      page,
      lastPage,
      total,
    };
  }

  async getOrganizationInvoice(
    organizationId: number,
    invoiceId: number,
  ): Promise<ApiMessageData> {
    const invoice = await this.orgInvoiceRepository.findOne({
      where: { id: invoiceId, organizationId },
    });

    if (!invoice) {
      throw new NotFoundException('Invoice not found for this organization');
    }

    return {
      message: SuccessResponseMessages.successGeneral,
      data: invoice,
    };
  }

  async getAllOrganizationInvoices(filter: OrganizationInvoiceFilterDto): Promise<ApiMessageDataPagination> {
    const page = filter.page || 1;
    const limit = filter.limit || 10;

    const qb = this.orgInvoiceRepository
      .createQueryBuilder('invoice')
      .leftJoinAndSelect('invoice.organization', 'organization')
      .orderBy('invoice.generatedAt', 'DESC')
      .skip((page - 1) * limit)
      .take(limit);

    if (filter.status) {
      qb.andWhere('invoice.status = :status', { status: filter.status });
    }

    if (filter.organizationId) {
      qb.andWhere('invoice.organizationId = :organizationId', { organizationId: filter.organizationId });
    }

    if (filter.month) {
      const { startDate, endDate } = this.parseMonthRange(filter.month, false);
      qb.andWhere('invoice.periodStart BETWEEN :startDate AND :endDate', { startDate, endDate });
    }

    if (filter.query) {
      qb.andWhere('(organization.name ILIKE :query OR invoice.invoiceNumber ILIKE :query)', {
        query: `%${filter.query}%`,
      });
    }

    const [items, total] = await qb.getManyAndCount();
    const lastPage = Math.ceil(total / limit);

    return {
      message: SuccessResponseMessages.successGeneral,
      data: items,
      page,
      lastPage,
      total,
    };
  }

  async getInvoiceById(invoiceId: number): Promise<ApiMessageData> {
    const invoice = await this.orgInvoiceRepository.findOne({
      where: { id: invoiceId },
      relations: ['organization'],
    });

    if (!invoice) {
      throw new NotFoundException('Invoice not found');
    }

    const sessions = await this.sessionRepository
      .createQueryBuilder('session')
      .innerJoin('session.user', 'user')
      .where('user.organizationId = :organizationId', { organizationId: invoice.organizationId })
      .andWhere('session.createdAt BETWEEN :startDate AND :endDate', {
        startDate: invoice.periodStart,
        endDate: invoice.periodEnd,
      })
      .select([
        'session.id as id',
        'session.createdAt as "createdAt"',
        'session.duration as duration',
        'user.id as "memberId"',
        'user.firstName as "firstName"',
        'user.lastName as "lastName"',
        'user.email as "email"',
      ])
      .orderBy('session.createdAt', 'ASC')
      .getRawMany();

    const sessionSummaries = sessions
      .map((session) => {
        const fullName = `${session.firstName || ''} ${session.lastName || ''}`.trim();
        const dateValue = session.createdAt ?? session.createdat ?? session.created_at;
        const dateObj = dateValue ? new Date(dateValue) : null;
        if (!dateObj || Number.isNaN(dateObj.getTime())) {
          return null;
        }

        return {
          sessionId: Number(session.id),
          memberId: Number(session.memberId),
          memberName: fullName || session.email || 'Unknown Member',
          duration: Number(session.duration || 0),
          conductedAt: dateObj,
        };
      })
      .filter(Boolean);

    return {
      message: SuccessResponseMessages.successGeneral,
      data: {
        ...invoice,
        sessionSummaries,
      },
    };
  }

  async updateOrganizationInvoice(invoiceId: number, dto: UpdateOrganizationInvoiceDto): Promise<ApiMessageData> {
    const invoice = await this.orgInvoiceRepository.findOne({
      where: { id: invoiceId },
    });

    if (!invoice) {
      throw new NotFoundException('Invoice not found');
    }

    if (dto.status !== undefined) {
      invoice.status = dto.status;
    }

    const saved = await this.orgInvoiceRepository.save(invoice);

    return {
      message: SuccessResponseMessages.successGeneral,
      data: saved,
    };
  }

  private parseMonthRange(month?: string, capCurrentToToday = false): {
    startDate: Date;
    endDate: Date;
    year: number;
    monthNumber: number;
  } {
    const monthPattern = /^\d{4}-\d{2}$/;
    const now = new Date();
    const selectedMonth = month && monthPattern.test(month)
      ? month
      : `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

    const [yearString, monthString] = selectedMonth.split('-');
    const year = Number(yearString);
    const monthNumber = Number(monthString);

    if (!year || !monthNumber || monthNumber < 1 || monthNumber > 12) {
      throw new BadRequestException('Invalid month format. Use YYYY-MM');
    }

    const startDate = new Date(year, monthNumber - 1, 1, 0, 0, 0, 0);
    let endDate = new Date(year, monthNumber, 0, 23, 59, 59, 999);

    const isCurrentMonth = year === now.getFullYear() && monthNumber === now.getMonth() + 1;
    if (capCurrentToToday && isCurrentMonth) {
      endDate = new Date(now);
    }

    return {
      startDate,
      endDate,
      year,
      monthNumber,
    };
  }

  private parseInvoiceDateRange(dto?: GenerateOrganizationInvoiceDto): { startDate: Date; endDate: Date } {
    if (dto?.startDate && dto?.endDate) {
      const startDate = new Date(dto.startDate);
      const endDate = new Date(dto.endDate);

      if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
        throw new BadRequestException('Invalid date range');
      }

      startDate.setHours(0, 0, 0, 0);
      endDate.setHours(23, 59, 59, 999);

      if (startDate > endDate) {
        throw new BadRequestException('Start date cannot be after end date');
      }

      return { startDate, endDate };
    }

    return this.parseMonthRange(undefined, true);
  }

  private async countOrganizationSessions(organizationId: number, startDate: Date, endDate: Date): Promise<number> {
    return this.sessionRepository
      .createQueryBuilder('session')
      .innerJoin('session.user', 'user')
      .where('user.organizationId = :organizationId', { organizationId })
      .andWhere('session.createdAt BETWEEN :startDate AND :endDate', { startDate, endDate })
      .getCount();
  }

  private async generateInvoiceNumber(
    organizationId: number,
    organizationName: string,
    year: number,
  ): Promise<string> {
    const yearStart = new Date(year, 0, 1, 0, 0, 0, 0);
    const yearEnd = new Date(year, 11, 31, 23, 59, 59, 999);

    const count = await this.orgInvoiceRepository.count({
      where: {
        organizationId,
        generatedAt: Between(yearStart, yearEnd),
      },
    });

    const cleanedName = (organizationName || '').replace(/[^a-zA-Z]/g, '').toUpperCase();
    const prefix = (cleanedName.slice(0, 3) || 'ORG').padEnd(3, 'X');
    const serial = String(count + 1).padStart(4, '0');
    const yearSuffix = String(year).slice(-2);

    return `${prefix}${serial}${yearSuffix}`;
  }

  private calculateEndDate(planType: PlanTypeEnum): Date | null {
    const currentDate = new Date();
    switch (planType) {
      case PlanTypeEnum.MONTHLY:
        return new Date(currentDate.setMonth(currentDate.getMonth() + 1));
      case PlanTypeEnum.YEARLY:
        return new Date(currentDate.setFullYear(currentDate.getFullYear() + 1));
      default:
        return null;
    }
  }

  // Plan CRUD Operations
  async createPlan(reqBody: CreatePlanDto): Promise<ApiMessageData> {
    this.logger.log(`Creating new plan: ${reqBody.name}`);
    const { name, description, price, planType, features } = reqBody;

    // Check if plan already exists
    const existingPlan = await this.planRepository.findOne({ where: { name } });
    if (existingPlan) {
      throw new BadRequestException(`Plan with name "${name}" already exists`);
    }

    let stripeProduct: Stripe.Response<Stripe.Product> = null;
    let stripePrice: Stripe.Response<Stripe.Price> = null;

    stripeProduct = await this.stripeHelper.createProduct(name, description);
    stripePrice = await this.stripeHelper.createProductPrice(stripeProduct.id, +price, planType);

    // Create plan
    let plan = this.planRepository.create({
      name,
      description,
      price,
      planType,
      features: [],
      stripePriceId: stripePrice.id,
      stripeProductId: stripeProduct.id,
    });
    plan = await this.planRepository.save(plan);
    this.logger.log(`Plan created with ID: ${plan.id}`);

    // Add features to plan
    if (features && features.length > 0) {
      for (const featureProp of features) {
        const feature = await this.featureRepository.findOne({
          where: { id: featureProp.featureId }
        });
        if (!feature) {
          throw new BadRequestException(`Feature with ID ${featureProp.featureId} not found`);
        }

        let planFeatureProperty = this.featurePropertyRepository.create({
          plan,
          feature,
          displayName: featureProp.displayName,
          description: featureProp.description,
          featureId: featureProp.featureId,
          properties: featureProp.properties
        });
        planFeatureProperty = await this.featurePropertyRepository.save(planFeatureProperty);
        plan.features.push(planFeatureProperty);
      }
      this.logger.log(`Added ${features.length} features to plan ${plan.id}`);
    }

    return {
      message: 'Plan created successfully',
      data: plan
    };
  }

  async getPlan(planId: number): Promise<ApiMessageData> {
    const plan = await this.planRepository.findOne({
      where: { id: planId },
      relations: ['features', 'features.feature']
    });
    if (!plan) {
      throw new NotFoundException(`Plan with ID ${planId} not found`);
    }
    return {
      message: SuccessResponseMessages.successGeneral,
      data: plan
    };
  }

  async getPlans(queryParams: PaginationQueryDto): Promise<any> {
    const { page = 1, limit = 10, sort = 'DESC' } = queryParams;

    const [plans, total] = await this.planRepository.findAndCount({
      relations: ['features', 'features.feature'],
      take: limit,
      skip: (page - 1) * limit,
      order: { id: sort }
    });

    const lastPage = Math.ceil(total / limit);

    return {
      message: SuccessResponseMessages.successGeneral,
      data: plans,
      page,
      lastPage,
      total
    };
  }

  async updatePlan(planId: number, reqBody: UpdatePlanDto): Promise<ApiMessageData> {
    this.logger.log(`Updating plan: ${planId}`);
    const { name, description, price, planType, features } = reqBody;

    let plan = await this.planRepository.findOne({
      where: { id: planId },
      relations: ['features', 'features.feature']
    });
    if (!plan) {
      throw new NotFoundException(`Plan with ID ${planId} not found`);
    }

    let stripeProduct: Stripe.Response<Stripe.Product> = null;
    let stripePrice: Stripe.Response<Stripe.Price> = null;
    let shouldUpdateStripeProduct = false;
    let shouldUpdateStripePrice = false;

    if (plan.stripeProductId) {
      stripeProduct = await this.stripeHelper.getProduct(plan.stripeProductId);
    }
    if (plan.stripePriceId) {
      stripePrice = await this.stripeHelper.getProductPrice(plan.stripePriceId);
    }

    // Check if new name is unique (if changing name)
    if (name && name !== plan.name) {
      const existingPlan = await this.planRepository.findOne({
        where: { name, id: Not(planId) }
      });
      if (existingPlan) {
        throw new BadRequestException(`Plan with name "${name}" already exists`);
      }
      plan.name = name;
      if (stripeProduct) {
        stripeProduct.name = name;
        shouldUpdateStripeProduct = true;
      }
    }

    if (description !== undefined && description !== plan.description) {
      plan.description = description;
      if (stripeProduct) {
        stripeProduct.description = description;
        shouldUpdateStripeProduct = true;
      }
    }

    if (planType && planType !== plan.planType) {
      plan.planType = planType;

      if (stripePrice) {
        await this.stripeHelper.archiveProductPrice(stripePrice.id);
      }

      const nextAmount = +(price ?? plan.price);
      if (stripeProduct) {
        stripePrice = await this.stripeHelper.createProductPrice(stripeProduct.id, nextAmount, plan.planType);
      } else {
        stripeProduct = await this.stripeHelper.createProduct(plan.name, plan.description);
        stripePrice = await this.stripeHelper.createProductPrice(stripeProduct.id, nextAmount, plan.planType);
        plan.stripeProductId = stripeProduct.id;
      }

      plan.stripePriceId = stripePrice.id;
      shouldUpdateStripePrice = false;
    }

    if (price !== undefined && price !== plan.price) {
      plan.price = price;

      if (stripePrice && plan.stripePriceId === stripePrice.id) {
        stripePrice.unit_amount = +price;
        shouldUpdateStripePrice = true;
      } else if (stripeProduct) {
        stripePrice = await this.stripeHelper.createProductPrice(stripeProduct.id, +price, plan.planType);
        plan.stripePriceId = stripePrice.id;
      } else {
        stripeProduct = await this.stripeHelper.createProduct(plan.name, plan.description);
        stripePrice = await this.stripeHelper.createProductPrice(stripeProduct.id, +price, plan.planType);
        plan.stripeProductId = stripeProduct.id;
        plan.stripePriceId = stripePrice.id;
      }
    }

    if (shouldUpdateStripeProduct && stripeProduct && plan.stripeProductId) {
      await this.stripeHelper.updateProduct(plan.stripeProductId, stripeProduct);
    }
    if (shouldUpdateStripePrice && stripePrice && plan.stripePriceId) {
      await this.stripeHelper.updatePrice(plan.stripePriceId, stripePrice);
    }

    plan = await this.planRepository.save(plan);
    this.logger.log(`Plan ${planId} basic info updated`);

    // Update features if provided
    if (features && features.length > 0) {
      // Remove old features
      await this.featurePropertyRepository.delete({ plan: { id: planId } });
      plan.features = [];

      // Add new features
      for (const featureProp of features) {
        const feature = await this.featureRepository.findOne({
          where: { id: featureProp.featureId }
        });
        if (!feature) {
          throw new BadRequestException(`Feature with ID ${featureProp.featureId} not found`);
        }

        let planFeatureProperty = this.featurePropertyRepository.create({
          plan,
          feature,
          displayName: featureProp.displayName,
          description: featureProp.description,
          featureId: featureProp.featureId,
          properties: featureProp.properties
        });
        planFeatureProperty = await this.featurePropertyRepository.save(planFeatureProperty);
        plan.features.push(planFeatureProperty);
      }
      this.logger.log(`Updated ${features.length} features for plan ${planId}`);
    }

    return {
      message: 'Plan updated successfully',
      data: plan
    };
  }

  async deletePlan(planId: number): Promise<ApiMessageData> {
    this.logger.log(`Deleting plan: ${planId}`);
    const plan = await this.planRepository.findOne({ where: { id: planId } });
    if (!plan) {
      throw new NotFoundException(`Plan with ID ${planId} not found`);
    }

    // Check if plan is in use by any organization
    const activePlans = await this.userPlanRepository.count({
      where: {
        planId: planId,
        isSubscriptionActive: true
      }
    });

    if (activePlans > 0) {
      throw new BadRequestException(
        `Cannot delete plan "${plan.name}" as it is currently assigned to ${activePlans} active subscription(s). Please cancel these subscriptions first.`
      );
    }

    // Delete all feature properties for this plan
    await this.featurePropertyRepository.delete({ plan: { id: planId } });

    // Delete the plan
    await this.planRepository.delete(planId);
    this.logger.log(`Plan ${planId} deleted successfully`);

    return {
      message: 'Plan deleted successfully',
      data: { planId, name: plan.name }
    };
  }

  // Feature Management
  async getFeatures(): Promise<ApiMessageData> {
    this.logger.log('Getting all available features');
    const features = await this.featureRepository.find({
      order: { module: 'ASC', name: 'ASC' }
    });

    return {
      message: SuccessResponseMessages.successGeneral,
      data: features
    };
  }

  // Individual User Subscription Management Methods
  async getAllIndividuals(paginationParams: PaginationQueryDto): Promise<ApiMessageDataPagination> {
    this.logger.log('Fetching all individual users with subscriptions');
    
    const { page = 1, limit = 10 } = paginationParams;

    // Fetch user plans with subscriptions (SubscriberType.USER only)
    const allUserPlans = await this.userPlanRepository.find({
      where: {
        subscriberType: SubscriberType.USER
      },
      relations: ['plan', 'usage'],
      order: { createdAt: 'DESC' }
    });

    // Get all user IDs from all user plans
    const allUserIds = allUserPlans.map(ind => ind.subscriberId || ind.userId);
    
    if (allUserIds.length > 0) {
      // Get full user details - only those who are NOT part of organizations
      const nonOrgUsers = await this.userRepository
        .createQueryBuilder('user')
        .where('user.id IN (:...userIds)', { userIds: allUserIds })
        .andWhere('user.organizationId IS NULL')
        .getMany();

      const nonOrgUserMap = new Map(nonOrgUsers.map(u => [u.id, u]));
      
      // Filter user plans to only include those not in organizations
      const filteredUserPlans = allUserPlans.filter(ind => {
        const userId = ind.subscriberId || ind.userId;
        return nonOrgUserMap.has(userId);
      });

      // Now apply pagination on the filtered results
      const totalFilteredIndividuals = filteredUserPlans.length;
      const startIndex = (page - 1) * limit;
      const endIndex = startIndex + limit;
      const paginatedUserPlans = filteredUserPlans.slice(startIndex, endIndex);

      const individualsWithSubscriptions = paginatedUserPlans.map(userPlan => {
        const userId = userPlan.subscriberId || userPlan.userId;
        const user = nonOrgUserMap.get(userId);
        
        return {
          user: {
            id: user?.id,
            email: user?.email,
            firstName: user?.firstName,
            lastName: user?.lastName,
            username: user?.username,
            imageUrl: user?.imageUrl,
            banned: user?.banned,
            createdAt: user?.createdAt,
            updatedAt: user?.updatedAt
          },
          subscription: {
            id: userPlan.id,
            planId: userPlan.planId,
            plan: {
              id: userPlan.plan?.id,
              name: userPlan.plan?.name,
              description: userPlan.plan?.description,
              price: userPlan.plan?.price,
              planType: userPlan.plan?.planType
            },
            isActive: userPlan.isSubscriptionActive,
            startDate: userPlan.startDate,
            endDate: userPlan.endDate,
            usageCount: userPlan.usage?.length || 0,
            createdAt: userPlan.createdAt
          }
        };
      });

      const lastPage = Math.ceil(totalFilteredIndividuals / limit);

      return {
        message: SuccessResponseMessages.successGeneral,
        data: individualsWithSubscriptions,
        page,
        lastPage,
        total: totalFilteredIndividuals
      };
    }

    return {
      message: SuccessResponseMessages.successGeneral,
      data: [],
      page,
      lastPage: 0,
      total: 0
    };
  }

  async getIndividualDetails(userId: number): Promise<ApiMessageData> {
    this.logger.log(`Fetching details for individual user: ${userId}`);
    
    const subscription = await this.userPlanRepository.findOne({
      where: {
        subscriberType: SubscriberType.USER,
        subscriberId: userId
      },
      relations: [
        'plan',
        'usage',
        'usage.planFeatureProperty',
        'usage.planFeatureProperty.feature'
      ]
    });

    if (!subscription) {
      throw new NotFoundException(`No subscription found for user ${userId}`);
    }

    // Get user details separately
    const userDetails = await this.userRepository.findOne({
      where: { id: userId }
    });

    // Format usage data with feature details and remaining counts
    const usageDetails = subscription.usage?.map(u => {
      const limit = u.planFeatureProperty?.properties?.limit ?? null;
      const usedCount = u.usageCount ?? 0;
      const remaining = limit !== null ? limit - usedCount : null;
      return {
        featureName: u.planFeatureProperty?.feature?.name || 'Unknown',
        displayName: u.planFeatureProperty?.displayName || 'Unknown',
        usedCount: usedCount,
        left: remaining,
        total: limit,
        isUnlimited: u.planFeatureProperty?.properties?.isUnlimited ?? false,
        limitType: u.planFeatureProperty?.properties?.limitType ?? null,
      };
    }) || [];

    return {
      message: SuccessResponseMessages.successGeneral,
      data: {
        userId,
        user: userDetails ? {
          id: userDetails.id,
          email: userDetails.email,
          firstName: userDetails.firstName,
          lastName: userDetails.lastName,
          username: userDetails.username,
          imageUrl: userDetails.imageUrl,
          banned: userDetails.banned,
          createdAt: userDetails.createdAt,
          updatedAt: userDetails.updatedAt
        } : null,
        subscription: {
          id: subscription.id,
          plan: {
            id: subscription.plan?.id,
            name: subscription.plan?.name,
            description: subscription.plan?.description,
            price: subscription.plan?.price,
            planType: subscription.plan?.planType,
          },
          isActive: subscription.isSubscriptionActive,
          startDate: subscription.startDate,
          endDate: subscription.endDate,
          usageCount: subscription.usage?.length || 0,
          usage: usageDetails,
          stripeCustomerId: subscription.stripeCustomerId,
          stripeSubscriptionId: subscription.stripeSubscriptionId
        }
      }
    };
  }

  async assignPlanToIndividual(userId: number, planId: number): Promise<ApiMessageData> {
    this.logger.log(`Assigning plan ${planId} to individual user ${userId}`);
    
    // Validate plan exists
    const plan = await this.planRepository.findOne({
      where: { id: planId },
      relations: ['features']
    });
    if (!plan) {
      throw new NotFoundException('Plan not found');
    }

    // Find existing subscription or create new one
    let subscription = await this.userPlanRepository.findOne({
      where: { 
        subscriberType: SubscriberType.USER,
        subscriberId: userId 
      },
      relations: ['usage']
    });

    if (!subscription) {
      // Create new subscription for individual
      subscription = this.userPlanRepository.create({
        subscriberType: SubscriberType.USER,
        subscriberId: userId,
        userId: userId,
        planId: plan.id,
        plan: plan,
        startDate: new Date(),
        endDate: this.calculateEndDate(plan.planType),
        resetDate: this.calculateEndDate(plan.planType),
        isSubscriptionActive: true,
      });
    } else {
      // Update existing subscription
      subscription.planId = plan.id;
      subscription.plan = plan;
      subscription.startDate = new Date();
      subscription.endDate = this.calculateEndDate(plan.planType);
      subscription.resetDate = this.calculateEndDate(plan.planType);
      subscription.isSubscriptionActive = true;

      // Remove old usage records
      if (subscription.usage?.length > 0) {
        await this.userPlanUsageRepository.remove(subscription.usage);
      }
    }

    // Create usage records BEFORE saving subscription
    subscription.usage = [];
    for (const feature of plan.features) {
      const usage = this.userPlanUsageRepository.create({
        planFeatureProperty: feature,
        planFeaturePropertyId: feature.id,
        usageCount: 0, // Start at 0 and increment as features are used
      });
      subscription.usage.push(usage);
    }

    // Save subscription with usage records in one operation
    const savedSubscription = await this.userPlanRepository.save(subscription);

    // Record in subscription history
    await this.subscriptionHistoryRepository.save({
      subscriberType: SubscriberType.USER,
      subscriberId: userId,
      userId: userId,
      plan,
      planId,
      subscriptionDate: new Date(),
      endDate: this.calculateEndDate(plan.planType),
      isActive: true,
      status: SubscriptionStatusEnum.SUBSCRIBED,
      paymentMethod: PaymentMethodEnum.ADMIN_ASSIGNED,
      amountPaid: 0, // Admin assigned, no payment
      transactionId: `admin_assign_user_${Date.now()}`,
    });

    return {
      message: 'Plan assigned to individual user successfully',
      data: {
        userId,
        plan: {
          id: plan.id,
          name: plan.name,
          price: plan.price,
        },
        subscription: {
          id: savedSubscription.id,
          isActive: savedSubscription.isSubscriptionActive,
          startDate: savedSubscription.startDate,
          endDate: savedSubscription.endDate,
        }
      },
    };
  }

  async getIndividualSubscription(userId: number): Promise<ApiMessageData> {
    this.logger.log(`Fetching subscription for individual user: ${userId}`);
    
    const subscription = await this.userPlanRepository.findOne({
      where: {
        subscriberType: SubscriberType.USER,
        subscriberId: userId
      },
      relations: [
        'plan',
        'usage',
        'usage.planFeatureProperty',
        'usage.planFeatureProperty.feature'
      ]
    });

    if (!subscription) {
      return {
        message: 'No subscription found for this user',
        data: null
      };
    }

    // Format usage with remaining counts
    const formattedUsage = subscription.usage?.map(u => {
      const limit = u.planFeatureProperty?.properties?.limit ?? null;
      const usedCount = u.usageCount ?? 0;
      const remaining = limit !== null ? limit - usedCount : null;
      return {
        id: u.id,
        planFeaturePropertyId: u.planFeaturePropertyId,
        featureName: u.planFeatureProperty?.feature?.name || 'Unknown',
        left: remaining,
        total: limit,
        usageCount: usedCount,
        updatedAt: u.updatedAt,
        createdAt: u.createdAt,
      };
    }) || [];

    return {
      message: SuccessResponseMessages.successGeneral,
      data: {
        id: subscription.id,
        planName: subscription.plan?.name,
        isSubscriptionActive: subscription.isSubscriptionActive,
        startDate: subscription.startDate,
        endDate: subscription.endDate,
        usage: formattedUsage,
        features: subscription.plan?.features || []
      }
    };
  }

  async getIndividualSubscriptionHistory(userId: number): Promise<ApiMessageData> {
    this.logger.log(`Fetching subscription history for individual user: ${userId}`);
    
    const history = await this.subscriptionHistoryRepository.find({
      where: {
        subscriberType: SubscriberType.USER,
        subscriberId: userId
      },
      relations: ['plan'],
      order: { subscriptionDate: 'DESC' }
    });

    return {
      message: SuccessResponseMessages.successGeneral,
      data: history
    };
  }

  async cancelIndividualSubscription(userId: number): Promise<ApiMessageData> {
    this.logger.log(`Cancelling subscription for individual user: ${userId}`);
    
    const subscription = await this.userPlanRepository.findOne({
      where: { 
        subscriberType: SubscriberType.USER,
        subscriberId: userId 
      },
      relations: ['plan']
    });

    if (!subscription) {
      throw new NotFoundException('No active subscription found for this user');
    }

    // Deactivate subscription
    subscription.isSubscriptionActive = false;
    await this.userPlanRepository.save(subscription);

    // Record cancellation in history
    await this.subscriptionHistoryRepository.save({
      subscriberType: SubscriberType.USER,
      subscriberId: userId,
      userId: userId,
      plan: subscription.plan,
      planId: subscription.planId,
      subscriptionDate: new Date(),
      endDate: subscription.endDate,
      isActive: false,
      status: SubscriptionStatusEnum.CANCELLED,
      paymentMethod: PaymentMethodEnum.ADMIN_ASSIGNED,
      amountPaid: 0,
      transactionId: `admin_cancel_user_${Date.now()}`,
    });

    return {
      message: 'Individual subscription cancelled successfully',
      data: {
        userId,
        subscriptionId: subscription.id,
        status: 'cancelled'
      },
    };
  }

  async updateIndividualUsage(userId: number, featureName: string, action: 'increment' | 'decrement' | 'reset'): Promise<ApiMessageData> {
    this.logger.log(`Updating usage for user ${userId}, feature: ${featureName}, action: ${action}`);
    
    const subscription = await this.userPlanRepository.findOne({
      where: {
        subscriberType: SubscriberType.USER,
        subscriberId: userId
      },
      relations: ['usage', 'usage.planFeatureProperty', 'usage.planFeatureProperty.feature']
    });

    if (!subscription) {
      throw new NotFoundException(`No subscription found for user ${userId}`);
    }

    const usage = subscription.usage?.find(u => u.planFeatureProperty?.feature?.name === featureName);
    if (!usage) {
      throw new NotFoundException(`Feature "${featureName}" not found in user's subscription`);
    }

    const limit = usage.planFeatureProperty?.properties?.limit ?? null;
    const previousCount = usage.usageCount ?? 0;
    let newCount = previousCount;

    switch (action) {
      case 'increment':
        if (limit !== null && previousCount >= limit) {
          throw new BadRequestException(`User has reached the limit of ${limit} for feature "${featureName}"`);
        }
        newCount = previousCount + 1;
        break;
      case 'decrement':
        newCount = Math.max(0, previousCount - 1);
        break;
      case 'reset':
        newCount = 0;
        break;
    }

    usage.usageCount = newCount;
    await this.userPlanUsageRepository.save(usage);

    const remaining = limit !== null ? limit - newCount : null;

    return {
      message: 'User usage updated successfully',
      data: {
        userId,
        featureName,
        previousCount,
        newCount,
        limit,
        remaining,
        action
      },
    };
  }

  async getAllFeedbacks(paginationParams: PaginationQueryDto): Promise<ApiMessageDataPagination> {
    this.logger.log('Fetching all session feedbacks');
    
    const { page = 1, limit = 10 } = paginationParams;

    const [feedbacks, total] = await this.sessionFeedbackRepository.findAndCount({
      relations: [
        'session',
        'session.user',
        'session.patient',
        'user'
      ],
      order: { createdAt: 'DESC' },
      take: limit,
      skip: (page - 1) * limit
    });

    // Format feedback data with session and user details
    const formattedFeedbacks = feedbacks.map(feedback => ({
      id: feedback.id,
      feedback: feedback.feedback,
      sessionId: feedback.sessionId,
      userId: feedback.userId,
      createdAt: feedback.createdAt,
      updatedAt: feedback.updatedAt,
      session: feedback.session ? {
        id: feedback.session.id,
        sessionType: feedback.session.sessionType,
        noteFormat: feedback.session.noteFormat,
        language: feedback.session.language,
        status: feedback.session.status,
        createdAt: feedback.session.createdAt,
        conductedBy: feedback.session.user ? {
          id: feedback.session.user.id,
          email: feedback.session.user.email,
          firstName: feedback.session.user.firstName,
          lastName: feedback.session.user.lastName,
        } : null,
      } : null,
      user: feedback.user ? {
        id: feedback.user.id,
        email: feedback.user.email,
        firstName: feedback.user.firstName,
        lastName: feedback.user.lastName,
      } : null,
    }));

    const lastPage = Math.ceil(total / limit);

    return {
      message: SuccessResponseMessages.successGeneral,
      data: formattedFeedbacks,
      page,
      lastPage,
      total
    };
  }

  async getFeedbackDetails(feedbackId: number): Promise<ApiMessageData> {
    this.logger.log(`Fetching feedback details for ID: ${feedbackId}`);

    const feedback = await this.sessionFeedbackRepository.findOne({
      where: { id: feedbackId },
      relations: [
        'session',
        'session.user',
        'session.patient',
        'session.appointment',
        'user'
      ]
    });

    if (!feedback) {
      throw new NotFoundException(`Feedback with ID ${feedbackId} not found`);
    }

    // Get conductor's organization info if exists
    const conductor = feedback.session?.user;
    let organizationInfo = null;
    if (conductor) {
      const conductorOrg = await this.organizationRepository.findOne({
        where: { id: conductor.organizationId },
        relations: ['userPlan', 'userPlan.plan']
      });
      organizationInfo = conductorOrg ? {
        id: conductorOrg.id,
        name: conductorOrg.name,
        slug: conductorOrg.slug,
        country: conductorOrg.country,
        state: conductorOrg.state,
        city: conductorOrg.city,
        subscription: conductorOrg.userPlan ? {
          planName: conductorOrg.userPlan.plan?.name,
          isActive: conductorOrg.userPlan.isSubscriptionActive,
          startDate: conductorOrg.userPlan.startDate,
          endDate: conductorOrg.userPlan.endDate,
        } : null,
      } : null;
    }

    return {
      message: SuccessResponseMessages.successGeneral,
      data: {
        id: feedback.id,
        feedback: feedback.feedback,
        createdAt: feedback.createdAt,
        updatedAt: feedback.updatedAt,
        session: feedback.session ? {
          id: feedback.session.id,
          sessionType: feedback.session.sessionType,
          noteFormat: feedback.session.noteFormat,
          language: feedback.session.language,
          status: feedback.session.status,
          duration: feedback.session.duration,
          createdAt: feedback.session.createdAt,
          updatedAt: feedback.session.updatedAt,
          patient: feedback.session.patient ? this.decryptPatientData({
            id: feedback.session.patient.id,
            firstName: feedback.session.patient.firstName,
            lastName: feedback.session.patient.lastName,
            mreNumber: feedback.session.patient.mreNumber,
          }) : null,
          appointment: feedback.session.appointment ? {
            id: feedback.session.appointment.id,
            appointmentDate: feedback.session.appointment.appointmentDate,
            status: feedback.session.appointment.status,
          } : null,
          conductor: feedback.session.user ? {
            id: feedback.session.user.id,
            email: feedback.session.user.email,
            firstName: feedback.session.user.firstName,
            lastName: feedback.session.user.lastName,
            organizationId: feedback.session.user.organizationId,
            organization: organizationInfo,
            subscriberType: feedback.session.user.organizationId ? 'organization' : 'individual',
          } : null,
        } : null,
        feedbackGivenBy: feedback.user ? {
          id: feedback.user.id,
          email: feedback.user.email,
          firstName: feedback.user.firstName,
          lastName: feedback.user.lastName,
        } : null,
      }
    };
  }

  private decryptPatientData(patient: any): any {
    const phiFields = [
      'mreNumber',
      'firstName',
      'lastName',
      'email',
      'phoneNumber',
      'medicalHistory',
      'allergies',
      'currentMedications',
      'chronicDiseases',
      'surgicalHistory',
      'emergencyContactName',
      'emergencyContactPhone',
      'insuranceProvider',
      'insurancePolicyNumber',
      'admissionReason',
    ];

    const decrypted = { ...patient };
    phiFields.forEach((field) => {
      if (decrypted[field] && typeof decrypted[field] === 'string' && decrypted[field].includes(':')) {
        try {
          decrypted[field] = this.encryptionService.decrypt(decrypted[field]);
        } catch (error) {
          // If decryption fails, keep original value
        }
      }
    });

    return decrypted;
  }
}
