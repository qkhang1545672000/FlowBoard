import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { WsException } from '@nestjs/websockets';
import { Socket } from 'socket.io';
import { SessionAuthService } from 'src/app/auth/session-auth/session-auth.service';
import { Request } from 'express';
import { User } from 'src/app/user/entities/user.entity';

export interface AuthenticatedRequest extends Request {
  user?: User;
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly sessionAuth: SessionAuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const contextType = context.getType();

    // 1. Trường hợp HTTP Controller (giữ nguyên logic cũ)
    if (contextType === 'http') {
      const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
      const fullUser = await this.sessionAuth.resolveAuthenticatedUser(
        request.headers,
      );

      if (fullUser) {
        request.user = fullUser;
        return true;
      }

      throw new UnauthorizedException('Bạn cần đăng nhập để tiếp tục');
    }

    // 2. Trường hợp WebSocket Gateway (BoardGateway)
    if (contextType === 'ws') {
      const client = context.switchToWs().getClient<Socket>();

      // Lấy headers từ handshake, đồng thời hỗ trợ cả client.handshake.auth.token
      const headers = { ...client.handshake.headers };
      // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
      const authToken = client.handshake.auth?.token;
      if (authToken && !headers.authorization) {
        headers.authorization = `Bearer ${authToken}`;
      }

      const fullUser = await this.sessionAuth.resolveAuthenticatedUser(headers);

      if (fullUser) {
        // Gắn user vào client.data để dùng trong @SubscribeMessage
        // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
        client.data.user = fullUser;
        return true;
      }

      throw new WsException('Bạn cần đăng nhập để thực hiện thao tác này');
    }

    return false;
  }
}
