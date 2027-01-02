import { Injectable, NotFoundException } from '@nestjs/common';

import { InjectRepository } from '@nestjs/typeorm';
import { PinoLogger } from 'nestjs-pino';
import { Verification } from 'src/app/auth/entities/verification.entity';
import { UserService } from 'src/app/user/user.service';
import { apiBadRequest } from 'src/shared/helpers/api-i18n';
import { Repository } from 'typeorm';
import { CloudinaryService } from '../cloudinary/cloudinary.service';
import { UpdateUserDto } from './dto/UpdateUser.dto';
import { User } from '../user/entities/user.entity';
import { SessionAuthService } from './session-auth/session-auth.service';
export interface AdminUserItemDto {
  id: string;
  name: string;
  email: string;
  image: string | null;
  isOnline: boolean;
  lastActiveAt: string | null;
  role: string;
  emailVerified: boolean;
  phone: string | null;
  birthday: Date | string | null;
  gender: string | null;
  xp: number;
  level: number;
  workspaceCount: number;
  createdAt?: string | null;
  updatedAt?: string | null;
}
export type AccountStatusFilter = 'all' | 'online' | 'offline';
export interface PaginatedAdminUsersResponse {
  data: AdminUserItemDto[];
  page: number;
  limit: number;
  total: number;
  hasMore: boolean;
  totalUsersCount: number;
  onlineUsersCount: number;
  offlineUsersCount: number;
}
@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(Verification)
    private readonly verificationRepository: Repository<Verification>,
    private readonly logger: PinoLogger,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    private readonly userService: UserService,
    private readonly cloudinaryService: CloudinaryService,
    private readonly sessionAuthService: SessionAuthService,
  ) {
    this.logger.setContext(AuthService.name);
  }

  async verifyEmailCustom(token: string, email: string) {
    const record = await this.verificationRepository.findOne({
      where: { value: token },
    });

    if (!record) {
      this.logger.warn({ msg: 'auth.verify.tokenNotFound', email });
      apiBadRequest('errors.auth.verificationFailed');
    }

    if (record.expiresAt.getTime() < Date.now()) {
      await this.verificationRepository.delete({ id: record.id });
      this.logger.warn({ msg: 'auth.verify.tokenExpired', email });
      apiBadRequest('errors.auth.tokenExpired');
    }

    if (record.identifier.toLowerCase() !== email.toLowerCase()) {
      this.logger.warn({
        msg: 'auth.verify.emailMismatch',
        tokenEmail: record.identifier,
        providedEmail: email,
      });
      apiBadRequest('errors.auth.emailMismatch');
    }

    await this.userService.verifyUser(email);
    await this.verificationRepository.delete({ id: record.id });

    this.logger.info({ msg: 'auth.email.verified', email });

    return {
      success: true,
      message: 'Xác thực email thành công!',
      user: null,
    };
  }

  async updateProfile(
    userId: string,
    updateData: UpdateUserDto & { image?: string },
  ) {
    const user = await this.userService.getUser(userId);

    if (!user) {
      throw new NotFoundException('Không tìm thấy người dùng!');
    }

    // Lọc bỏ các trường có giá trị undefined để tránh ghi đè dữ liệu cũ
    const filteredUpdateData = Object.fromEntries(
      Object.entries(updateData).filter(([_, value]) => value !== undefined),
    );

    // Merge dữ liệu cũ chỉ với các trường thực sự được gửi lên
    Object.assign(user, filteredUpdateData);

    // Lưu vào database
    return await this.userService.saveUser(user);
  }

  async getAllUsersForAdmin(
    page = 1,
    limit = 10,
    status: AccountStatusFilter = 'all',
  ): Promise<PaginatedAdminUsersResponse> {
    const safePage = Math.max(1, Number(page) || 1);
    const safeLimit = Math.max(1, Math.min(100, Number(limit) || 10));

    // 1. Lấy tất cả user đang hoạt động (TypeORM tự lọc deletedAt IS NULL)
    const users = await this.userRepository.find({
      order: { createdAt: 'DESC' },
    });

    if (users.length === 0) {
      return {
        data: [],
        page: safePage,
        limit: safeLimit,
        total: 0,
        hasMore: false,
        totalUsersCount: 0,
        onlineUsersCount: 0,
        offlineUsersCount: 0,
      };
    }

    // 2. Kiểm tra trạng thái online từ SessionAuthService
    const userIds = users.map((u) => u.id);
    const onlineStatusMap =
      await this.sessionAuthService.checkUsersOnlineStatus(userIds);

    const getIsOnline = (userId: string): boolean => {
      if (onlineStatusMap instanceof Map) {
        return Boolean(onlineStatusMap.get(userId));
      }
      return Boolean((onlineStatusMap as Record<string, boolean>)?.[userId]);
    };

    // 3. Map dữ liệu và đếm tổng số online / offline
    let onlineUsersCount = 0;
    const mappedUsers: AdminUserItemDto[] = users.map((user) => {
      const isOnline = getIsOnline(user.id);
      if (isOnline) onlineUsersCount += 1;

      return {
        id: user.id,
        name: user.name,
        email: user.email,
        image: user.image ?? null,
        isOnline,
        lastActiveAt:
          (user as { updatedAt?: Date }).updatedAt?.toISOString?.() ??
          (user as { createdAt?: Date }).createdAt?.toISOString?.() ??
          null,
        role: user.role,
        emailVerified: user.emailVerified,
        phone: user.phone,
        birthday: user.birthday,
        gender: user.gender,
        xp: user.xp,
        level: user.level,
        workspaceCount: 0,
        createdAt:
          (user as { createdAt?: Date }).createdAt?.toISOString?.() ?? null,
        updatedAt:
          (user as { updatedAt?: Date }).updatedAt?.toISOString?.() ?? null,
      };
    });

    const totalUsersCount = mappedUsers.length;
    const offlineUsersCount = totalUsersCount - onlineUsersCount;

    // 4. Phân loại theo trạng thái đăng nhập (all | online | offline)
    const filteredUsers = mappedUsers.filter((user) => {
      if (status === 'online') return user.isOnline;
      if (status === 'offline') return !user.isOnline;
      return true;
    });

    // 5. Phân trang theo công thức hasMore = page * limit < total
    const total = filteredUsers.length;
    const start = (safePage - 1) * safeLimit;
    const paginatedUsers = filteredUsers.slice(start, start + safeLimit);
    const hasMore = safePage * safeLimit < total;

    return {
      data: paginatedUsers,
      page: safePage,
      limit: safeLimit,
      total,
      hasMore,
      totalUsersCount,
      onlineUsersCount,
      offlineUsersCount,
    };
  }

  async addUserXp(userId: string, amount = 5) {
    const XP_PER_LEVEL = 100;

    const user = await this.userRepository.findOne({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException('Không tìm thấy người dùng');
    }

    const oldLevel = user.level ?? 1;
    const oldXp = Math.max(0, user.xp ?? 0);

    const newXp = oldXp + amount;
    const newLevel = Math.floor(newXp / XP_PER_LEVEL) + 1;
    const leveledUp = newLevel > oldLevel;

    user.xp = newXp;
    user.level = newLevel;

    await this.userRepository.save(user);

    return {
      success: true,
      message: leveledUp
        ? `Đã cộng +${amount} XP! Chúc mừng lên cấp ${newLevel}`
        : `Đã cộng +${amount} XP thành công`,
      data: {
        id: user.id,
        xp: user.xp,
        level: user.level,
        currentLevelXp: user.xp % XP_PER_LEVEL,
        xpPerLevel: XP_PER_LEVEL,
        leveledUp,
      },
    };
  }
}
