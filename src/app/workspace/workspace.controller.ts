import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  HttpCode,
  HttpStatus,
  UseGuards,
  ForbiddenException,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';

import { WorkspaceService } from './workspace.service';
import { CreateWorkspaceDto } from './dto/create-workspace.dto';
import { UpdateWorkspaceDto } from './dto/update-workspace.dto';
import { AddMemberDto } from './dto/add-member.dto';
import { InviteMemberDto } from './dto/InviteMember.dto';
import { WorkspaceResponseDto } from './dto/workspace-response.dto';
import { SessionAuthGuard } from 'src/core/guards/session-auth.guard';
import { CurrentUser } from 'src/shared/decorators/current-user.decorator';
import { User } from '../user/entities/user.entity';
import { WorkspaceRole } from 'src/shared/types/workspace-role.enum';
import { Workspace } from './entities/workspace.entity';
import {
  PaginationQueryDto,
  WorkspaceFilterType,
} from './dto/PaginationQuery.dto';
import {
  calculateDynamicProgress,
  calculateTimeRemaining,
} from 'src/shared/helpers/caculaterDate';
@UseGuards(SessionAuthGuard)
@ApiTags('Quản lý Workspace')
@ApiBearerAuth()
@Controller('workspaces')
export class WorkspaceController {
  constructor(private readonly workspaceService: WorkspaceService) {}

  private mapWorkspaceResponse(
    ws: Workspace & { progress?: number; timeRemaining?: string },
  ) {
    return {
      id: ws.id,
      name: ws.name,
      slug: ws.slug,
      updatedAt: ws.updatedAt,
      startDate: ws.startDate ?? null,
      dueDate: ws.dueDate ?? null,
      progress:
        ws.progress ?? calculateDynamicProgress(ws.startDate, ws.dueDate),
      timeRemaining:
        ws.timeRemaining ?? calculateTimeRemaining(ws.startDate, ws.dueDate),
      boardsCount: ws.boards ? ws.boards.length : 0, // Đếm số lượng board trong workspace
      members: ws.members
        ? ws.members.map((m) => ({
            id: m.userId,
            roleWorkspace: m.role,
            name: m.user?.name || 'Member',
            image: m.user?.image || null,
            joinedAt: m.createdAt,
          }))
        : [],
    };
  }

  // ==========================================
  // WORKSPACE CRUD ENDPOINTS
  // ==========================================

  @Post()
  @ApiOperation({
    summary: 'Tạo không gian làm việc mới (Workspace)',
    operationId: 'workspace_create',
  })
  @ApiCreatedResponse({ type: WorkspaceResponseDto })
  async createWorkspace(
    @CurrentUser() user: User,
    @Body() dto: CreateWorkspaceDto,
  ) {
    const workspace = await this.workspaceService.createWorkspace(user.id, dto);
    return this.mapWorkspaceResponse(workspace);
  }
  @Get('unread-status')
  @ApiOperation({
    summary: 'Lấy danh sách các Workspace có tin nhắn chưa đọc khi đăng nhập',
  })
  async getUnreadWorkspaces(@CurrentUser() user: User) {
    const unreadWorkspaceIds =
      await this.workspaceService.getUnreadWorkspaceIds(user.id);
    return { unreadWorkspaceIds };
  }
  @Get()
  @ApiOkResponse({ type: [WorkspaceResponseDto] })
  async getMyWorkspaces(
    @CurrentUser() user: User,
    @Query() query: PaginationQueryDto,
  ) {
    const { page = 1, limit = 10, type = WorkspaceFilterType.ALL } = query;

    const result = await this.workspaceService.getUserWorkspaces(
      user.id,
      page,
      limit,
      type,
    );

    return {
      data: result.data.map((ws) => this.mapWorkspaceResponse(ws)),
      total: result.total,
      hasMore: result.hasMore,
      page,
      limit,
    };
  }

  @Get('/w')
  @ApiOkResponse({ type: [WorkspaceResponseDto] })
  async getWorkspaces(
    @CurrentUser() user: User,
    @Query() query: PaginationQueryDto,
  ) {
    const { page = 1, limit = 10 } = query;

    // Bỏ tham số type khi gọi service
    const result = await this.workspaceService.getWorkspaces(
      user.id,
      page,
      limit,
    );

    return {
      data: result.data.map((ws) => this.mapWorkspaceResponse(ws)),
      total: result.total,
      hasMore: result.hasMore,
      page,
      limit,
    };
  }
  @Get(':id')
  @ApiOperation({
    summary: 'Lấy chi tiết Workspace và danh sách Boards theo ID',
  })
  async getWorkspaceDetail(
    @CurrentUser() currentUser: User,
    @Param('id') id: string,
  ) {
    return this.workspaceService.getWorkspaceWithBoards(currentUser, id);
  }

  @Patch(':id')
  @ApiOperation({
    summary: 'Cập nhật thông tin Workspace',
    operationId: 'workspace_update',
  })
  @ApiOkResponse({ type: WorkspaceResponseDto })
  async updateWorkspace(
    @Param('id') id: string,
    @Body() dto: UpdateWorkspaceDto,
  ) {
    const workspace = await this.workspaceService.updateWorkspace(id, dto);
    return this.mapWorkspaceResponse(workspace);
  }

  @Delete(':id')
  @ApiOperation({
    summary: 'Xóa Workspace',
    operationId: 'workspace_delete',
  })
  @ApiOkResponse({
    schema: { example: { success: true } },
  })
  @HttpCode(HttpStatus.OK)
  async deleteWorkspace(@Param('id') id: string) {
    return this.workspaceService.deleteWorkspace(id);
  }

  // ==========================================
  // MEMBER MANAGEMENT ENDPOINTS
  // ==========================================

  @Post(':id/members')
  @ApiOperation({
    summary: 'Thêm thành viên vào Workspace',
    operationId: 'workspace_add_member',
  })
  @ApiCreatedResponse({ description: 'Thêm thành viên thành công' })
  async addMember(@Param('id') id: string, @Body() dto: AddMemberDto) {
    return this.workspaceService.addMember(id, dto);
  }

  @Patch(':id/members/:userId')
  @ApiOperation({
    summary: 'Cập nhật vai trò (Role) của thành viên',
    operationId: 'workspace_update_member_role',
  })
  @ApiOkResponse({ description: 'Cập nhật vai trò thành công' })
  async updateMemberRole(
    @CurrentUser() user: User,
    @Param('id') workspaceId: string,
    @Param('userId') userId: string,
    @Body('role') role: WorkspaceRole,
  ) {
    const isOwn = await this.workspaceService.checkIsOwnOrLeaderWorkspace(
      workspaceId,
      user.id,
    );
    if (!isOwn) {
      throw new ForbiddenException(
        'Bạn không có quyền thực hiện thao tác này!',
      );
    }
    return this.workspaceService.updateMemberRole(
      workspaceId,
      userId,
      role,
      user,
    );
  }

  @Delete(':id/members/:userId')
  @ApiOperation({
    summary: 'Xóa thành viên khỏi Workspace',
    operationId: 'workspace_remove_member',
  })
  @ApiOkResponse({
    schema: { example: { success: true } },
  })
  @HttpCode(HttpStatus.OK)
  async removeMember(
    @Param('id') workspaceId: string,
    @Param('userId') userId: string,
  ) {
    return this.workspaceService.removeMember(workspaceId, userId);
  }

  // ==========================================
  // INVITATION ENDPOINTS (MỚI BỔ SUNG)
  // ==========================================

  @Post(':id/invitations')
  @ApiOperation({
    summary: 'Gửi lời mời gia nhập Workspace qua Email',
    operationId: 'workspace_send_invitation',
  })
  @ApiCreatedResponse({ description: 'Gửi lời mời thành công' })
  async sendInvitation(
    @Param('id') id: string,
    @CurrentUser() inviter: User,
    @Body() dto: InviteMemberDto,
  ) {
    return this.workspaceService.sendInvitation(id, inviter, dto);
  }
  @Post(':id/join-requests')
  @ApiOperation({
    summary: 'Gửi yêu cầu tham gia Workspace tới Owner',
    operationId: 'workspace_request_join',
  })
  @ApiCreatedResponse({ description: 'Gửi yêu cầu tham gia thành công' })
  async requestJoinWorkspace(
    @Param('id') id: string,
    @CurrentUser() requester: User,
  ) {
    return this.workspaceService.requestJoinWorkspace(id, requester);
  }

  @Post('invitations/accept')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Chấp nhận lời mời gia nhập Workspace qua Token',
    operationId: 'workspace_accept_invitation',
  })
  @ApiOkResponse({ description: 'Gia nhập Workspace thành công' })
  async acceptInvitation(
    @Query('token') token: string,
    @CurrentUser() user: User,
  ) {
    return this.workspaceService.acceptInvitation(token, user);
  }

  @Post('invitations/refuse')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Chấp nhận lời mời gia nhập Workspace qua Token',
    operationId: 'workspace_accept_invitation',
  })
  @ApiOkResponse({ description: 'Từ chối gia nhập Workspace thành công' })
  async refuseInvitation(
    @Query('token') token: string,
    @CurrentUser() user: User,
  ) {
    return this.workspaceService.refuseInvitation(token, user);
  }
  @Post('join-requests/accept')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Owner chấp nhận yêu cầu tham gia Workspace của member',
    operationId: 'workspace_accept_join_request',
  })
  @ApiOkResponse({ description: 'Chấp nhận yêu cầu tham gia thành công' })
  async acceptJoinRequest(
    @Query('token') token: string,
    @CurrentUser() owner: User,
  ) {
    return this.workspaceService.acceptJoinRequest(token, owner);
  }

  @Post('join-requests/refuse')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Owner từ chối yêu cầu tham gia Workspace của member',
    operationId: 'workspace_refuse_join_request',
  })
  @ApiOkResponse({ description: 'Từ chối yêu cầu tham gia thành công' })
  async refuseJoinRequest(
    @Query('token') token: string,
    @CurrentUser() owner: User,
  ) {
    return this.workspaceService.refuseJoinRequest(token, owner);
  }

  @Patch(':id/read')
  @ApiOperation({
    summary: 'Cập nhật thời gian đọc/xem cuối cùng trong Workspace',
    operationId: 'workspace_update_last_read',
  })
  @ApiOkResponse({ description: 'Cập nhật thành công' })
  @HttpCode(HttpStatus.OK)
  async updateLastRead(
    @Param('id') workspaceId: string,
    @CurrentUser() user: User,
  ) {
    return this.workspaceService.updateLastRead(workspaceId, user.id);
  }
}
