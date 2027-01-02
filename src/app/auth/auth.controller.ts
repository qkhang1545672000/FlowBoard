import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Query,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConsumes,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { plainToInstance } from 'class-transformer';
import {
  type AccountStatusFilter,
  AuthService,
} from 'src/app/auth/auth.service';
import { SessionAuthService } from 'src/app/auth/session-auth/session-auth.service';
import { UserResponseDto } from 'src/app/user/dto/user-response.dto';
import { User } from 'src/app/user/entities/user.entity';
import { UserService } from 'src/app/user/user.service';
import { SessionAuthGuard } from 'src/core/guards/session-auth.guard';
import { CurrentUser } from 'src/shared/decorators/current-user.decorator';
import { ResEx } from 'src/swagger/response-examples';
import { UpdateUserDto } from './dto/UpdateUser.dto';
import { FileInterceptor } from '@nestjs/platform-express';
import { CloudinaryService } from '../cloudinary/cloudinary.service';
import { AddXpDto } from './dto/add-xp.dto';

@ApiTags('Xác thực (Auth)')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly userService: UserService,
    private readonly sessionAuth: SessionAuthService,
    private readonly cloudinaryService: CloudinaryService,
  ) {}

  private mapUserResponse(user: User) {
    return plainToInstance(UserResponseDto, user, {
      excludeExtraneousValues: true,
    });
  }

  private async sessionFromRequest(req: { headers: any }) {
    const ctx = await this.sessionAuth.resolveSessionContext(req.headers);

    if (!ctx) return null;

    return {
      user: this.mapUserResponse(ctx.user),
      session: {
        token: ctx.session.token,
        expiresAt: ctx.session.expiresAt,
      },
    };
  }

  @Get('verify-email')
  @ApiOperation({
    summary: 'Xác minh email qua token (query)',
    operationId: 'auth_verify_email',
  })
  @ApiOkResponse({
    description: 'Ví dụ phản hồi',
    schema: { example: ResEx.auth.verifyEmail },
  })
  async verifyEmail(
    @Query('token') token: string,
    @Query('email') email: string,
  ) {
    return this.authService.verifyEmailCustom(token, email);
  }

  @Get('me')
  @ApiOperation({
    summary: 'Lấy thông tin user hiện tại (Bearer hoặc cookie session)',
    operationId: 'auth_get_me',
  })
  @ApiOkResponse({
    description:
      'Ví dụ khi đã đăng nhập; khi không có session trả authenticated: false',
    schema: { example: ResEx.auth.me },
  })
  @ApiBearerAuth()
  async getCurrentUser(@Req() req: any) {
    const session = await this.sessionFromRequest(req);

    if (!session?.user) {
      return {
        success: false,
        authenticated: false,
        message: 'Not authenticated',
        user: null,
      };
    }

    const fullUser = await this.userService.getUser(session.user.id);

    return {
      success: true,
      authenticated: true,
      user: fullUser ? this.mapUserResponse(fullUser) : session.user,
    };
  }

  @Get('account')
  @ApiOperation({
    summary: 'Lấy danh sách tất cả user (có phân trang & lọc online/offline)',
    operationId: 'get_all_account',
  })
  async getAllAccounts(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('status') status?: AccountStatusFilter,
  ) {
    const validStatus: AccountStatusFilter =
      status === 'online' || status === 'offline' ? status : 'all';

    return this.authService.getAllUsersForAdmin(
      Number(page) || 1,
      Number(limit) || 10,
      validStatus,
    );
  }

  @Get('session')
  @ApiOperation({
    summary: 'Lấy session (token, hết hạn, user)',
    operationId: 'auth_get_session',
  })
  @ApiOkResponse({
    description: 'Ví dụ khi có session',
    schema: { example: ResEx.auth.session },
  })
  @ApiBearerAuth()
  async getSession(@Req() req: any) {
    const session = await this.sessionFromRequest(req);

    if (!session?.session) {
      return {
        success: false,
        authenticated: false,
      };
    }

    return {
      success: true,
      authenticated: true,
      session: {
        token: session.session.token,
        expiresAt: session.session.expiresAt,
      },
      user: session.user,
    };
  }

  @Get('check')
  @ApiOperation({
    summary: 'Kiểm tra đã đăng nhập hay chưa',
    operationId: 'auth_check',
  })
  @ApiOkResponse({
    description: 'Ví dụ phản hồi',
    schema: { example: ResEx.auth.check },
  })
  @ApiBearerAuth()
  @HttpCode(HttpStatus.OK)
  async checkAuth(@Req() req: any) {
    const session = await this.sessionFromRequest(req);

    if (!session?.user) {
      return {
        authenticated: false,
        user: null,
      };
    }

    return {
      authenticated: true,
      user: session.user,
    };
  }
  @UseGuards(SessionAuthGuard)
  @Patch()
  @ApiOperation({ summary: 'Cập nhật thông tin cá nhân và ảnh đại diện' })
  @ApiConsumes('multipart/form-data') // Khai báo để Swagger hiểu form-data chứa cả file và text
  @UseInterceptors(FileInterceptor('file')) // 'file' là tên field gửi ảnh lên từ FormData
  async updateProfile(
    @CurrentUser() currentUser: User,
    @UploadedFile() file: Express.Multer.File,
    @Body() updateUserDto: UpdateUserDto,
  ) {
    let imageUrl: string | undefined;

    // Nếu người dùng có chọn file ảnh mới để tải lên
    if (file) {
      const uploadResult = await this.cloudinaryService.uploadWithContext(
        file,
        {
          scope: 'avatar',
          publicId: `user_${currentUser.id}`,
        },
        'image',
      );
      imageUrl = uploadResult.secure_url;
    }

    // Gọi service xử lý update vào cơ sở dữ liệu (kết hợp cả dữ liệu chữ và ảnh mới nếu có)
    return this.authService.updateProfile(currentUser.id, {
      ...updateUserDto,
      ...(imageUrl && { image: imageUrl }),
    });
  }

  @UseGuards(SessionAuthGuard)
  @Patch(':id/xp')
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Cộng XP cho tài khoản (đủ 100 XP tự động lên 1 Level)',
    operationId: 'auth_add_user_xp',
  })
  async addUserXp(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() addXpDto: AddXpDto,
  ) {
    return this.authService.addUserXp(id, addXpDto.amount ?? 5);
  }
}
