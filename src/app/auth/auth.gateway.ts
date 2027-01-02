/* eslint-disable @typescript-eslint/no-explicit-any */
import {
  WebSocketGateway,
  SubscribeMessage,
  MessageBody,
  ConnectedSocket,
  WebSocketServer,
  OnGatewayConnection,
  OnGatewayDisconnect,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';

@WebSocketGateway({
  cors: {
    origin: '*',
  },
  namespace: '/auth',
})
export class AuthGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server: Server;

  private userSockets = new Map<string, Set<string>>(); // userId -> Set<socketId>
  private socketUserMap = new Map<string, string>(); // socketId -> userId
  private disconnectTimeouts = new Map<string, NodeJS.Timeout>();

  /** Helper in thời gian đến mili-giây để soi thứ tự sự kiện */
  private ts(): string {
    return new Date().toISOString().split('T')[1].slice(0, 12);
  }

  /** Helper in tóm tắt trạng thái hiện tại của 3 Map */
  private dumpState(label: string) {
    const socketsObj: Record<string, string[]> = {};
    this.userSockets.forEach((set, uid) => {
      socketsObj[uid] = Array.from(set);
    });
    const timeoutsArr = Array.from(this.disconnectTimeouts.keys());

    console.log(
      `[${this.ts()}] [STATE:${label}]`,
      JSON.stringify({
        userSockets: socketsObj,
        socketUserMapSize: this.socketUserMap.size,
        pendingOfflineTimeouts: timeoutsArr,
      }),
    );
  }

  /**
   * Hàm kiểm tra xem một user có đang online thực sự qua WebSocket hay không
   */
  isUserOnline(userId: string): boolean {
    const sockets = this.userSockets.get(userId);
    const hasActiveSocket = !!sockets && sockets.size > 0;
    const isWaitingReconnect = this.disconnectTimeouts.has(userId);
    const result = hasActiveSocket || isWaitingReconnect;

    console.log(
      `[${this.ts()}] [CHECK:isUserOnline] userId=${userId} -> ${result} (activeSockets=${sockets?.size ?? 0}, waitingReconnect=${isWaitingReconnect})`,
    );

    return result;
  }

  handleConnection(client: Socket) {
    console.log(
      `[${this.ts()}] [CONNECT] client.id=${client.id} | totalSocketUserMap=${this.socketUserMap.size}`,
    );
  }

  handleDisconnect(client: Socket) {
    const userId = this.socketUserMap.get(client.id);
    console.log(
      `[${this.ts()}] [DISCONNECT:START] client.id=${client.id} | mappedUserId=${userId ?? 'NONE (KHÔNG TÌM THẤY TRONG MAP)'}`,
    );

    if (!userId) {
      this.dumpState('DISCONNECT_NO_USER');
      return;
    }

    this.socketUserMap.delete(client.id);
    const sockets = this.userSockets.get(userId);

    if (sockets) {
      const deleted = sockets.delete(client.id);
      console.log(
        `[${this.ts()}] [DISCONNECT:REMOVED] userId=${userId} | deleted=${deleted} | remainingSockets=${sockets.size}`,
      );

      if (sockets.size === 0) {
        if (this.disconnectTimeouts.has(userId)) {
          clearTimeout(this.disconnectTimeouts.get(userId));
          console.log(
            `[${this.ts()}] [DISCONNECT:CLEAR_OLD_TIMEOUT] userId=${userId}`,
          );
        }

        console.log(
          `[${this.ts()}] [DISCONNECT:START_3S_TIMER] userId=${userId}`,
        );

        const timeout = setTimeout(() => {
          const currentSockets = this.userSockets.get(userId);
          console.log(
            `[${this.ts()}] [TIMER_FIRED] userId=${userId} | currentSockets=${currentSockets?.size ?? 0}`,
          );

          if (!currentSockets || currentSockets.size === 0) {
            this.userSockets.delete(userId);
            this.server.emit('user-status-changed', {
              userId,
              isOnline: false,
            });
            console.log(
              `[${this.ts()}] [EMIT:OFFLINE_AFTER_TIMER] userId=${userId}`,
            );
          } else {
            console.log(
              `[${this.ts()}] [TIMER_ABORTED] userId=${userId} đang có ${currentSockets.size} socket hoạt động`,
            );
          }
          this.disconnectTimeouts.delete(userId);
          this.dumpState('AFTER_TIMER');
        }, 3000);

        this.disconnectTimeouts.set(userId, timeout);
      }
    } else {
      console.log(
        `[${this.ts()}] [DISCONNECT:WARN] userId=${userId} có trong socketUserMap nhưng KHÔNG có trong userSockets!`,
      );
    }

    this.dumpState('AFTER_DISCONNECT');
  }

  @SubscribeMessage('user-online')
  handleUserOnline(
    @MessageBody() userId: string,
    @ConnectedSocket() client: Socket,
  ) {
    console.log(
      `[${this.ts()}] [EVENT:user-online] payloadUserId=${userId ?? 'EMPTY'} | client.id=${client.id}`,
    );

    if (!userId) return;

    if (this.disconnectTimeouts.has(userId)) {
      clearTimeout(this.disconnectTimeouts.get(userId));
      this.disconnectTimeouts.delete(userId);
      console.log(
        `[${this.ts()}] [ONLINE:CANCEL_TIMER] Hủy timer offline cho userId=${userId}`,
      );
    }

    // Kiểm tra xem client.id này có đang gắn nhầm với userId cũ không
    const prevUserId = this.socketUserMap.get(client.id);
    if (prevUserId && prevUserId !== userId) {
      console.log(
        `[${this.ts()}] [ONLINE:WARN_SOCKET_REUSED] client.id=${client.id} trước đó thuộc ${prevUserId}, giờ đổi sang ${userId}`,
      );
    }

    if (!this.userSockets.has(userId)) {
      this.userSockets.set(userId, new Set());
    }

    this.userSockets.get(userId)!.add(client.id);
    this.socketUserMap.set(client.id, userId);

    this.dumpState('AFTER_ONLINE');

    this.server.emit('user-status-changed', {
      userId,
      isOnline: true,
    });
    console.log(
      `[${this.ts()}] [EMIT:ONLINE] userId=${userId} | client.id=${client.id}`,
    );
  }

  @SubscribeMessage('user-offline')
  handleUserOffline(
    @MessageBody() userId: string,
    @ConnectedSocket() client: Socket,
  ) {
    console.log(
      `[${this.ts()}] [EVENT:user-offline] payloadUserId=${userId ?? 'EMPTY'} | client.id=${client.id}`,
    );

    if (!userId) {
      console.log(`[${this.ts()}] [OFFLINE:ABORT] Thiếu userId!`);
      return;
    }

    if (this.disconnectTimeouts.has(userId)) {
      clearTimeout(this.disconnectTimeouts.get(userId));
      this.disconnectTimeouts.delete(userId);
      console.log(
        `[${this.ts()}] [OFFLINE:CLEAR_TIMER] Đã hủy timer 3s của userId=${userId}`,
      );
    }

    const sockets = this.userSockets.get(userId);
    console.log(
      `[${this.ts()}] [OFFLINE:SOCKETS_FOUND] userId=${userId} ->`,
      sockets ? Array.from(sockets) : 'undefined',
    );

    if (sockets) {
      for (const socketId of sockets) {
        this.socketUserMap.delete(socketId);
        console.log(
          `[${this.ts()}] [OFFLINE:DELETE_SOCKET] Xóa socketId=${socketId} của userId=${userId}`,
        );
      }
      this.userSockets.delete(userId);
    }

    this.socketUserMap.delete(client.id);

    this.dumpState('AFTER_OFFLINE');

    this.server.emit('user-status-changed', {
      userId,
      isOnline: false,
    });
    console.log(
      `[${this.ts()}] [EMIT:OFFLINE] userId=${userId} đã OFFLINE hoàn toàn`,
    );
  }
}
