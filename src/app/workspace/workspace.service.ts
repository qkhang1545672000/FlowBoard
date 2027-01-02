/* eslint-disable @typescript-eslint/no-unsafe-assignment */
import {
  Injectable,
  ConflictException,
  ForbiddenException,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource, In, FindOperator } from 'typeorm';
import { randomBytes } from 'crypto';
import { ConfigService } from '@nestjs/config';

import { Workspace } from './entities/workspace.entity';
import { WorkspaceMember } from './entities/workspace-member.entity';
import { WorkspaceInvitation } from './entities/workspace-invitation.entity';
import { User } from 'src/app/user/entities/user.entity';

import { WorkspaceRole } from 'src/shared/types/workspace-role.enum';
import { apiNotFound } from 'src/shared/helpers/api-i18n';
import { CreateWorkspaceDto } from './dto/create-workspace.dto';
import { UpdateWorkspaceDto } from './dto/update-workspace.dto';
import { AddMemberDto } from './dto/add-member.dto';
import { InviteMemberDto } from './dto/InviteMember.dto';
import { EmailService } from '../email/email.service'; // Điều chỉnh path nếu cần
import { InvitationStatus } from 'src/shared/types/invitation-status.enum';
import { Board } from '../board/entities/board.entity';
import { WorkspaceFilterType } from './dto/PaginationQuery.dto';
import { SessionAuthService } from '../auth/session-auth/session-auth.service';
import { TaskMember } from '../task/entities/task-member.entity';
import { Task } from '../task/entities/task.entity';
import { BoardMember } from '../board/entities/board-member.entity';
import { ColumnEntity } from '../column/entities/column.entity';
import { PinoLogger } from 'nestjs-pino';
import {
  NotificationScope,
  NotificationType,
} from 'src/shared/types/notification.enum';
import { NotificationService } from '../notification/notification.service';
import { Message } from '../chat/entities/message.entity';
import {
  calculateDynamicProgress,
  calculateTimeRemaining,
} from 'src/shared/helpers/caculaterDate';
interface BoardRaw {
  id: string;
  title: string;
  slug: string;
  startDate: Date | null;
  dueDate: Date | null;
  tasksCount: string;
  membersCount: string;
  updatedAt: Date;
}
@Injectable()
export class WorkspaceService {
  constructor(
    @InjectRepository(Workspace)
    private readonly workspaceRepository: Repository<Workspace>,
    @InjectRepository(WorkspaceMember)
    private readonly memberRepository: Repository<WorkspaceMember>,
    @InjectRepository(WorkspaceInvitation)
    private readonly invitationRepository: Repository<WorkspaceInvitation>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(Message)
    private readonly messageRepository: Repository<Message>,
    @InjectRepository(Board)
    private readonly boardRepository: Repository<Board>,
    private readonly emailService: EmailService,
    private readonly configService: ConfigService,
    private readonly dataSource: DataSource,
    private readonly sessionAuthService: SessionAuthService,
    private readonly logger: PinoLogger,
    private readonly notificationService: NotificationService,
  ) {}

  // ==========================================
  // 1. TRUY VẤN (READ)
  // ==========================================

  async checkIsOwnOrLeaderWorkspace(
    workspaceId: string,
    userId: string,
  ): Promise<boolean> {
    const member = await this.memberRepository.findOne({
      where: {
        workspaceId,
        userId,
        role: In([WorkspaceRole.OWNER, WorkspaceRole.LEADER_WORKSPACE]), // Kiểm tra role thuộc ADMIN hoặc LEADER
      },
    });

    return !!member; // Trả về true nếu tìm thấy, false nếu không tìm thấy
  }

  async checkIsOwnOrLeaderWorkspaceWithBoard(
    boardId: string,
    userId: string,
  ): Promise<boolean> {
    // 1. Tìm board theo boardId để lấy workspaceId liên kết
    const board = await this.boardRepository.findOne({
      where: { id: boardId },
    });

    // Nếu không tìm thấy board, trả về false luôn
    if (!board || !board.workspaceId) {
      return false;
    }

    // 2. Dùng workspaceId và userId để tìm trong bảng WorkspaceMember
    // Kiểm tra xem user có mang quyền OWNER hoặc LEADER_WORKSPACE không
    const member = await this.memberRepository.findOne({
      where: {
        workspaceId: board.workspaceId,
        userId: userId,
        role: In([WorkspaceRole.OWNER, WorkspaceRole.LEADER_WORKSPACE]),
      },
    });

    // 3. Trả về true nếu tìm thấy bản ghi thỏa mãn, ngược lại trả về false
    return !!member;
  }

  async getWorkspaceById(id: string): Promise<Workspace> {
    const workspace = await this.workspaceRepository.findOne({
      where: { id },
      relations: {
        members: {
          user: true, // Lấy chi tiết thông tin User nằm trong WorkspaceMember
        },
      },
    });

    if (!workspace) {
      apiNotFound('errors.workspace.notFound');
    }

    return workspace;
  }

  async getUserWorkspaces(
    userId: string,
    page: number = 1,
    limit: number = 10,
    type: WorkspaceFilterType = WorkspaceFilterType.ALL,
  ): Promise<{ data: any[]; total: number; hasMore: boolean }> {
    const skip = (page - 1) * limit;

    // 1. Tạo điều kiện lọc cơ bản theo userId
    const whereCondition: {
      userId: string;
      role?: WorkspaceRole | FindOperator<WorkspaceRole>;
    } = { userId };

    // 2. Lọc theo type truyền vào
    if (type === WorkspaceFilterType.OWNED) {
      // Chỉ lấy Workspace do user này sở hữu / làm OWNER
      whereCondition.role = WorkspaceRole.OWNER;
    } else if (type === WorkspaceFilterType.JOINED) {
      // 👉 Dùng In() để lấy cả MEMBER_WORKSPACE và LEADER_WORKSPACE
      whereCondition.role = In([
        WorkspaceRole.MEMBER_WORKSPACE,
        WorkspaceRole.LEADER_WORKSPACE,
      ]);
    }

    // 3. Truy vấn bảng WorkspaceMember
    const [members, total] = await this.memberRepository.findAndCount({
      where: whereCondition,
      relations: {
        workspace: {
          boards: true,
          members: {
            user: true,
          },
        },
      },
      order: {
        workspace: {
          updatedAt: 'DESC',
        },
      },
      skip,
      take: limit,
    });

    // 4. Lấy đối tượng Workspace ra khỏi Member
    const workspaces = members
      .map((m) => m.workspace)
      .filter(Boolean)
      .map((ws) => ({
        ...ws,
        startDate: ws.startDate ?? null,
        dueDate: ws.dueDate ?? null,
        progress: calculateDynamicProgress(ws.startDate, ws.dueDate),
        timeRemaining: calculateTimeRemaining(ws.startDate, ws.dueDate),
      }));
    const hasMore = page * limit < total;

    return { data: workspaces, total, hasMore };
  }

  async getWorkspaces(
    userId: string,
    page: number = 1,
    limit: number = 10,
  ): Promise<{ data: any[]; total: number; hasMore: boolean }> {
    // 1. Tính số lượng bản ghi cần bỏ qua (offset) dựa trên trang hiện tại
    const skip = (page - 1) * limit;

    // 2. Truy vấn toàn bộ Workspace trên CSDL kèm quan hệ boards và members (và thông tin user của từng member)
    const [workspaces, total] = await this.workspaceRepository.findAndCount({
      relations: {
        boards: true,
        members: {
          user: true,
        },
      },
      order: {
        updatedAt: 'DESC', // Sắp xếp Workspace mới cập nhật lên đầu
      },
      skip,
      take: limit,
    });

    // 3. Chuẩn hóa dữ liệu trả về cho từng Workspace
    const data = workspaces.map((ws) => {
      const members = ws.members ?? [];
      const boards = ws.boards ?? [];

      // Tìm xem userId hiện tại có nằm trong danh sách thành viên của Workspace này không
      const currentMember = members.find((m) => m.userId === userId);

      return {
        ...ws,
        startDate: ws.startDate ?? null,
        dueDate: ws.dueDate ?? null,
        // Tính tiến độ (%) và thời gian còn lại động theo ngày bắt đầu / kết thúc
        progress: calculateDynamicProgress(ws.startDate, ws.dueDate),
        timeRemaining: calculateTimeRemaining(ws.startDate, ws.dueDate),
        // Tổng số board (dự án) trong Workspace
        boardsCount: boards.length,
        // Tổng số thành viên đã tham gia Workspace
        memberCount: members.length,
        // Cờ boolean: true = đã tham gia, false = chưa tham gia (dùng để ẩn/hiện nút "Yêu cầu tham gia")
        isJoined: Boolean(currentMember),
        // Vai trò của user hiện tại trong Workspace (null nếu chưa tham gia)
        myRole: currentMember?.role ?? null,
      };
    });

    // 4. Kiểm tra xem còn trang tiếp theo để phân trang (infinite scroll) hay không
    const hasMore = page * limit < total;

    return { data, total, hasMore };
  }

  // ==========================================
  // 2. TẠO MỚI WORKSPACE (CREATE WITH TRANSACTION)
  // ==========================================

  async createWorkspace(
    ownerId: string,
    dto: CreateWorkspaceDto,
  ): Promise<Workspace> {
    // 1. Kiểm tra trùng lặp slug
    const existing = await this.workspaceRepository.findOne({
      where: { slug: dto.slug },
    });
    if (existing) {
      throw new ConflictException('Slug đã tồn tại, vui lòng chọn slug khác');
    }

    // 2. Sử dụng QueryRunner để đảm bảo tính toàn vẹn dữ liệu (Transaction)
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      // Tạo Workspace
      const workspace = queryRunner.manager.create(Workspace, dto);
      const savedWorkspace = await queryRunner.manager.save(workspace);

      // Gán Owner vào Workspace Members
      const member = queryRunner.manager.create(WorkspaceMember, {
        workspaceId: savedWorkspace.id,
        userId: ownerId,
        role: WorkspaceRole.OWNER,
      });
      await queryRunner.manager.save(member);

      // Commit Transaction
      await queryRunner.commitTransaction();

      // Trả về kết quả kèm quan hệ
      return this.getWorkspaceById(savedWorkspace.id);
    } catch (error) {
      // Rollback nếu có lỗi xảy ra
      await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      // Giải phóng kết nối
      await queryRunner.release();
    }
  }

  async getWorkspaceWithBoards(user: User, workspaceId: string) {
    // 1. Lấy thông tin Workspace kèm danh sách thành viên
    const workspace = await this.workspaceRepository.findOne({
      where: { id: workspaceId },
      relations: {
        members: {
          user: true,
        },
      },
      select: {
        id: true,
        name: true,
        description: true,
        startDate: true,
        dueDate: true,
        members: {
          id: true,
          role: true,
          createdAt: true,
          user: {
            id: true,
            email: true,
            name: true,
            image: true,
          },
        },
      },
    });

    if (!workspace) {
      throw new NotFoundException('Không tìm thấy Workspace');
    }

    // 2. Lấy danh sách ID của tất cả user trong workspace
    const membersList = workspace.members ?? [];
    const userIds = membersList.map((m) => m.user.id);

    // 3. Gọi hàm xác nhận trạng thái online từ SessionAuthService
    const onlineStatusMap =
      await this.sessionAuthService.checkUsersOnlineStatus(userIds);

    // Kiểm tra xem user hiện tại có phải là ADMIN hoặc OWNER của workspace này không
    const currentMember = membersList.find((m) => m.user.id === user.id);
    const isAdminOrOwner =
      currentMember && ['ADMIN', 'OWNER'].includes(currentMember.role);

    // 4. Truy vấn danh sách Boards trong Workspace (Lọc theo quyền user)
    const boardQuery = this.boardRepository
      .createQueryBuilder('board')
      .where('board.workspaceId = :workspaceId', { workspaceId });

    // Nếu không phải Admin/Owner của Workspace, chỉ lấy những board mà user này là thành viên
    if (!isAdminOrOwner) {
      boardQuery.innerJoin(
        'board_members',
        'bm_filter',
        'bm_filter.board_id = board.id AND bm_filter.user_id = :userId',
        { userId: user.id },
      );
    }

    const boards = await boardQuery
      .select([
        'board.id AS id',
        'board.title AS title',
        'board.slug AS slug',
        'board.startDate AS "startDate"',
        'board.dueDate AS "dueDate"',
        'board.updatedAt AS "updatedAt"',
      ])
      .addSelect((subQuery) => {
        return subQuery
          .select('COUNT(task.id)', 'tasksCount')
          .from('tasks', 'task')
          .innerJoin('columns', 'column', 'column.id = task.column_id')
          .where('column.board_id = board.id');
      }, 'tasksCount')
      .addSelect((subQuery) => {
        return subQuery
          .select('COUNT(bm.id)', 'membersCount')
          .from('board_members', 'bm')
          .where('board.id = bm.board_id');
      }, 'membersCount')
      .orderBy('board.updatedAt', 'DESC')
      .getRawMany<BoardRaw>();

    // 5. Trả về kết quả, map thêm isOnline cho user và thông tin thời gian cho board
    return {
      id: workspace.id,
      name: workspace.name,
      description: workspace.description,
      startDate: workspace.startDate ?? null,
      dueDate: workspace.dueDate ?? null,
      members: membersList.map((m) => ({
        id: m.id,
        role: m.role,
        joinedAt: m.createdAt,
        user: {
          id: m.user?.id,
          email: m.user?.email,
          name: m.user?.name,
          image: m.user?.image,
          isOnline: m.user?.id ? (onlineStatusMap[m.user.id] ?? false) : false,
        },
      })),
      boards: boards.map((b) => ({
        id: b.id,
        title: b.title,
        slug: b.slug,
        startDate: b.startDate,
        dueDate: b.dueDate,
        progress: calculateDynamicProgress(b.startDate, b.dueDate),
        timeRemaining: calculateTimeRemaining(b.startDate, b.dueDate),
        tasksCount: parseInt(b.tasksCount || '0', 10),
        membersCount: parseInt(b.membersCount || '0', 10),
        updatedAt: b.updatedAt,
      })),
    };
  }
  // ==========================================
  // 3. CẬP NHẬT WORKSPACE (UPDATE)
  // ==========================================

  async updateWorkspace(
    id: string,
    dto: UpdateWorkspaceDto,
  ): Promise<Workspace> {
    const workspace = await this.getWorkspaceById(id);

    // Kiểm tra slug mới nếu có sự thay đổi
    if (dto.slug && dto.slug !== workspace.slug) {
      const existing = await this.workspaceRepository.findOne({
        where: { slug: dto.slug },
      });
      if (existing) {
        throw new ConflictException('Slug đã tồn tại, vui lòng chọn slug khác');
      }
    }

    Object.assign(workspace, dto);
    await this.workspaceRepository.save(workspace);

    return workspace;
  }

  // ==========================================
  // 4. XÓA WORKSPACE (DELETE)
  // ==========================================

  async deleteWorkspace(id: string): Promise<{ success: boolean }> {
    const workspace = await this.getWorkspaceById(id);

    // Xóa Workspace (Cascade trong PostgreSQL sẽ tự dọn dẹp các thành viên & bảng liên quan)
    await this.workspaceRepository.remove(workspace);

    return { success: true };
  }

  // ==========================================
  // 5. QUẢN LÝ THÀNH VIÊN (MEMBERS)
  // ==========================================

  async addMember(
    workspaceId: string,
    dto: AddMemberDto,
  ): Promise<WorkspaceMember> {
    await this.getWorkspaceById(workspaceId);

    const existingMember = await this.memberRepository.findOne({
      where: { workspaceId, userId: dto.userId },
    });

    if (existingMember) {
      throw new ConflictException(
        'Người dùng đã là thành viên của Workspace này',
      );
    }

    const member = this.memberRepository.create({
      workspaceId,
      userId: dto.userId,
      role: dto.role ?? WorkspaceRole.MEMBER_WORKSPACE,
    });

    return this.memberRepository.save(member);
  }
  async getWorkspaceMemberIds(workspaceId: string): Promise<string[]> {
    // Ví dụ dùng Prisma để tìm các thành viên thuộc workspace:
    const members = await this.memberRepository.find({
      where: { workspaceId },
      select: { userId: true },
    });
    return members.map((m) => m.userId);
  }

  async updateMemberRole(
    workspaceId: string,
    userId: string,
    role: WorkspaceRole,
    currentUser: User,
  ): Promise<WorkspaceMember> {
    const workspace = await this.workspaceRepository.findOne({
      where: { id: workspaceId },
    });

    if (!workspace) {
      throw new NotFoundException('Workspace không tồn tại');
    }

    let promotedToLeader = false;
    let demotedLeaderId: string | null = null;

    const updatedMember = await this.memberRepository.manager.transaction(
      async (transactionalEntityManager) => {
        const memberRepository =
          transactionalEntityManager.getRepository(WorkspaceMember);

        // 1. Tìm thành viên cần cập nhật role
        const member = await memberRepository.findOne({
          where: { workspaceId, userId },
        });

        if (!member) {
          throw new NotFoundException(
            'Không tìm thấy thành viên trong workspace',
          );
        }

        // 🛡️ BẢO VỆ OWNER
        if (
          member.role === WorkspaceRole.OWNER &&
          role !== WorkspaceRole.OWNER
        ) {
          throw new BadRequestException('Không thể thay đổi quyền của Owner');
        }

        const oldRole = member.role;

        // 2. Nếu gán role mới là LEADER_WORKSPACE -> hạ cấp leader cũ khác (nếu có)
        if (role === WorkspaceRole.LEADER_WORKSPACE) {
          const previousLeader = await memberRepository.findOne({
            where: { workspaceId, role: WorkspaceRole.LEADER_WORKSPACE },
          });

          if (
            previousLeader &&
            previousLeader.userId !== userId &&
            previousLeader.role !== WorkspaceRole.OWNER
          ) {
            previousLeader.role = WorkspaceRole.MEMBER_WORKSPACE;
            await memberRepository.save(previousLeader);
            demotedLeaderId = previousLeader.userId;
          }
        }

        // 3. Cập nhật role mới cho thành viên hiện tại
        member.role = role;
        const savedMember = await memberRepository.save(member);

        // Xác định người được thăng làm Leader mới
        if (
          oldRole !== WorkspaceRole.LEADER_WORKSPACE &&
          role === WorkspaceRole.LEADER_WORKSPACE
        ) {
          promotedToLeader = true;
        }

        // Xác định trường hợp chính người đang giữ LEADER_WORKSPACE bị hạ xuống MEMBER_WORKSPACE
        if (
          oldRole === WorkspaceRole.LEADER_WORKSPACE &&
          role === WorkspaceRole.MEMBER_WORKSPACE
        ) {
          demotedLeaderId = userId;
        }

        return savedMember;
      },
    );

    // 4. Bắn thông báo sau khi transaction commit thành công
    if (promotedToLeader) {
      await this.notificationService.createNotificationForScope({
        senderId: currentUser?.id || null,
        type: NotificationType.WORKSPACE_ACTIVITY,
        scope: NotificationScope.DIRECT,
        specificUserId: userId,
        workspaceId,
        metadata: {
          title: `Bạn đã được bổ nhiệm làm Trưởng nhóm (Leader) tại Workspace '${workspace.name}'`,
          workspaceSlug: workspace.slug,
          action: 'NEW_LEADER',
        },
      });
    }

    if (demotedLeaderId) {
      await this.notificationService.createNotificationForScope({
        senderId: currentUser?.id || null,
        type: NotificationType.WORKSPACE_ACTIVITY,
        scope: NotificationScope.DIRECT,
        specificUserId: demotedLeaderId,
        workspaceId,
        metadata: {
          title: `Bạn đã được chuyển thành Thành viên thường tại Workspace '${workspace.name}'`,
          workspaceSlug: workspace.slug,
          action: 'DEMOTED_MEMBER',
        },
      });
    }

    return updatedMember;
  }

  async removeMember(
    workspaceId: string,
    userId: string,
  ): Promise<{ success: boolean; message?: string }> {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      // 1. Kiểm tra thành viên có tồn tại trong workspace không
      const member = await queryRunner.manager.findOne(WorkspaceMember, {
        where: { workspaceId, userId },
      });

      if (!member) {
        apiNotFound('errors.workspace.memberNotFound');
      }

      // Không cho phép xóa OWNER khỏi Workspace trực tiếp
      if (member.role === WorkspaceRole.OWNER) {
        throw new ForbiddenException(
          'Không thể xóa Chủ sở hữu (OWNER) khỏi Workspace',
        );
      }

      // 2. Tìm tất cả các Board thuộc Workspace này
      const boards = await queryRunner.manager.find(Board, {
        where: { workspaceId },
      });
      const boardIds = boards.map((b) => b.id);

      if (boardIds.length > 0) {
        // Kiểm tra user có trong bảng board_members của các board này không
        const boardMembers = await queryRunner.manager.find(BoardMember, {
          where: {
            boardId: In(boardIds),
            userId: userId,
          },
          relations: { board: true },
        });

        // Lấy tất cả các Column thuộc các Board đó
        const columns = await queryRunner.manager.find(ColumnEntity, {
          where: { boardId: In(boardIds) },
        });
        const columnIds = columns.map((c) => c.id);

        let taskMembers: TaskMember[] = [];
        if (columnIds.length > 0) {
          const tasks = await queryRunner.manager.find(Task, {
            where: { columnId: In(columnIds) },
          });
          const taskIds = tasks.map((t) => t.id);

          if (taskIds.length > 0) {
            // Kiểm tra user có được gán vào task nào không (bảng task_members)
            taskMembers = await queryRunner.manager.find(TaskMember, {
              where: {
                taskId: In(taskIds),
                userId: userId,
              },
              relations: {
                task: {
                  column: {
                    board: true,
                  },
                },
              },
            });
          }
        }

        // 3. Tổng hợp danh sách các board mà thành viên này đang tham gia hoặc có task đảm nhiệm
        const participatingBoardsMap = new Map<string, string>(); // boardId -> boardTitle

        boardMembers.forEach((bm) => {
          if (bm.board) {
            participatingBoardsMap.set(bm.board.id, bm.board.title);
          }
        });

        taskMembers.forEach((tm) => {
          const board = tm.task?.column?.board;
          if (board) {
            participatingBoardsMap.set(board.id, board.title);
          }
        });

        // 4. Nếu thành viên vẫn đang tham gia board/task -> Chặn xóa và thông báo
        if (participatingBoardsMap.size > 0) {
          const projectNames = Array.from(participatingBoardsMap.values()).join(
            ', ',
          );
          throw new BadRequestException(
            `Không thể xóa thành viên này vì đang tham gia vào các dự án/board: [${projectNames}]. Vui lòng gỡ thành viên khỏi các board và task trước khi xóa khỏi workspace.`,
          );
        }
      }

      // 5. Nếu không vướng board hoặc task nào, tiến hành xóa thành viên khỏi workspace
      await queryRunner.manager.remove(WorkspaceMember, member);

      // Commit Transaction thành công
      await queryRunner.commitTransaction();
      return {
        success: true,
        message: 'Đã xóa thành viên khỏi workspace thành công',
      };
    } catch (error) {
      // Rollback toàn bộ nếu có lỗi xảy ra
      await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }
  }

  // ==========================================
  // 6. TÍNH NĂNG MỜI THÀNH VIÊN (INVITATIONS)
  // ==========================================

  // Gửi email lời mời tham gia Workspace
  async sendInvitation(
    workspaceId: string,
    inviter: User,
    dto: InviteMemberDto,
  ) {
    const workspace = await this.getWorkspaceById(workspaceId);

    // 1. Kiểm tra nếu email đã là thành viên chính thức của Workspace
    const targetUser = await this.userRepository.findOne({
      where: { email: dto.email },
    });

    if (targetUser) {
      const existingMember = await this.memberRepository.findOne({
        where: { workspaceId, userId: targetUser.id },
      });

      if (existingMember) {
        throw new ConflictException(
          'Người dùng đã là thành viên của Workspace này',
        );
      }
    }

    // 2. 🛑 KIỂM TRA LỜI MỜI ĐANG CHỜ (PENDING) TRƯỚC ĐÓ
    // Nếu email này đã nhận được lời mời vào workspace này và vẫn đang PENDING thì không gửi lại nữa
    const existingPendingInvitation = await this.invitationRepository.findOne({
      where: {
        workspaceId,
        email: dto.email,
        status: InvitationStatus.PENDING,
      },
    });

    if (existingPendingInvitation) {
      // 🔥 Tạo thông báo cho chính người gửi (inviter) biết là đã gửi lời mời này rồi
      await this.notificationService.createNotificationForScope({
        senderId: inviter.id,
        type: NotificationType.SYSTEM, // Hoặc thông báo hệ thống
        scope: NotificationScope.DIRECT,
        specificUserId: inviter.id, // Gửi cho chính người đang thao tác
        workspaceId: workspaceId,
        title: `Bạn đã gửi lời mời tham gia Workspace '${workspace.name}' tới email ${dto.email} trước đó rồi.`,
        metadata: {
          customTitle: 'Bạn đã gửi lời mời kết bạn trước đó',
          targetEmail: dto.email,
        },
      });

      // Trả về lỗi/thông báo cho client (hoặc quăng BadRequestException tùy ý bạn muốn hiện toast lỗi thế nào)
      throw new BadRequestException(
        `Bạn đã gửi lời mời tới ${dto.email} trước đó rồi và lời mời vẫn đang chờ phản hồi.`,
      );
    }

    // 3. Vô hiệu hóa lời mời cũ đang chờ (Đoạn này giữ nguyên nếu muốn logic cũ, nhưng vì ở trên đã chặn PENDING rồi thì có thể tùy chọn giữ hay bỏ.
    // Tuy nhiên nếu bạn muốn hệ thống tự động ghi đè/hủy cũ tạo mới thì bỏ chặn ở bước 2 đi.
    // Còn nếu muốn "nếu đã gửi rồi thì từ chối gửi thêm và báo đã gửi" thì dùng logic ở bước 2 này).

    // 4. Tạo Token và hết hạn sau 7 ngày
    const token = randomBytes(32).toString('hex');
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 7);

    const invitation = this.invitationRepository.create({
      workspaceId,
      email: dto.email,
      inviterId: inviter.id,
      role: dto.role ?? WorkspaceRole.MEMBER_WORKSPACE,
      token,
      expiresAt,
      status: InvitationStatus.PENDING,
    });

    await this.invitationRepository.save(invitation);

    // 5. Nếu người nhận ĐÃ CÓ TÀI KHOẢN trong hệ thống -> Tạo luôn thông báo In-app Realtime cho người nhận
    if (targetUser) {
      await this.notificationService.createNotificationForScope({
        senderId: inviter.id,
        type: NotificationType.WORKSPACE_INVITE,
        scope: NotificationScope.DIRECT,
        specificUserId: targetUser.id,
        workspaceId: workspaceId,
        title: `${inviter.name || inviter.email} đã mời bạn tham gia Workspace '${workspace.name}'`,
        metadata: {
          token,
          inviterName: inviter.name || inviter.email,
          workspaceName: workspace.name,
          content: '',
        },
      });
      return {
        success: true,
        message: 'Đã gửi lời mời hệ thống thành công',
      };
    }

    // 6. Gửi email bất đồng bộ (Không dùng await để không bắt client phải chờ)
    const clientUrl = this.configService.get<string>(
      'CLIENT_URL',
      'http://localhost:3000',
    );
    const acceptUrl = `${clientUrl}/invitations/accept?token=${token}`;
    const inviterName = inviter.name || inviter.email;

    void this.emailService
      .sendWorkspaceInvitationEmail(
        dto.email,
        inviterName,
        workspace.name,
        acceptUrl,
      )
      .catch((err) => {
        this.logger.error({
          msg: 'Background email send failed',
          // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
          error: err.message,
        });
      });

    return {
      success: true,
      message: 'Đã gửi lời mời thành công qua Email và Hệ thống',
    };
  }
  // Yêu cầu tham gia workspace
  async requestJoinWorkspace(workspaceId: string, requester: User) {
    const workspace = await this.getWorkspaceById(workspaceId);

    // 1. Kiểm tra nếu người dùng đã là thành viên chính thức của Workspace
    const existingMember = await this.memberRepository.findOne({
      where: { workspaceId, userId: requester.id },
    });

    if (existingMember) {
      throw new ConflictException('Bạn đã là thành viên của Workspace này rồi');
    }

    // 2. Kiểm tra nếu người dùng đã gửi yêu cầu tham gia trước đó và vẫn đang PENDING
    const existingPendingRequest = await this.invitationRepository.findOne({
      where: {
        workspaceId,
        email: requester.email,
        status: InvitationStatus.PENDING,
      },
    });

    if (existingPendingRequest) {
      throw new BadRequestException(
        `Bạn đã gửi yêu cầu tham gia Workspace '${workspace.name}' trước đó rồi và đang chờ Owner duyệt.`,
      );
    }

    // 3. Tìm Workspace Owner của Workspace này để gửi thông báo duyệt
    const workspaceOwner = await this.memberRepository.findOne({
      where: {
        workspaceId,
        role: WorkspaceRole.OWNER, // ⚠️ Đổi thành 'role' nếu trong DB/Entity của bạn tên cột là role
      },
    });

    if (!workspaceOwner) {
      throw new NotFoundException(
        'Không tìm thấy chủ sở hữu (Owner) của Workspace này',
      );
    }

    // 4. Tạo Token và thời hạn hết hạn sau 7 ngày
    const token = randomBytes(32).toString('hex');
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 7);

    const joinRequest = this.invitationRepository.create({
      workspaceId,
      email: requester.email,
      inviterId: requester.id, // Ở đây là ID của người gửi yêu cầu tham gia
      role: WorkspaceRole.MEMBER_WORKSPACE,
      token,
      expiresAt,
      status: InvitationStatus.PENDING,
    });

    await this.invitationRepository.save(joinRequest);

    // 5. Gửi thông báo In-app Realtime tới Workspace Owner
    const requesterName = requester.name || requester.email;

    await this.notificationService.createNotificationForScope({
      senderId: requester.id,
      type: NotificationType.WORKSPACE_INVITE, // Hoặc thêm NotificationType.WORKSPACE_JOIN_REQUEST nếu có
      scope: NotificationScope.DIRECT,
      specificUserId: workspaceOwner.userId,
      workspaceId: workspaceId,
      title: `${requesterName} đã gửi yêu cầu tham gia Workspace '${workspace.name}'`,
      metadata: {
        token,
        requestId: joinRequest.id,
        requesterId: requester.id,
        requesterName,
        requesterEmail: requester.email,
        workspaceName: workspace.name,
        isJoinRequest: true, // Cờ phân biệt với lời mời từ Owner gửi đi
        content: '',
      },
    });

    return {
      success: true,
      message: `Đã gửi yêu cầu tham gia Workspace '${workspace.name}' tới Owner thành công`,
    };
  }

  // Chấp nhận lời mời từ link/token trong email
  // workspace.service.ts

  async acceptInvitation(token: string, user: User) {
    // 1. Tìm lời mời & workspace trước
    const invitation = await this.invitationRepository.findOne({
      where: { token },
    });

    if (!invitation) {
      throw new NotFoundException('Lời mời không tồn tại hoặc đã bị xóa');
    }

    const workspaceDetail = await this.workspaceRepository.findOne({
      where: { id: invitation.workspaceId },
    });

    if (!workspaceDetail) {
      throw new NotFoundException('Workspace không tồn tại');
    }

    const notifi =
      await this.notificationService.findNotificationByTokenJsonb(token);

    // 2. Kiểm tra trạng thái lời mời
    if (invitation.status === InvitationStatus.ACCEPTED) {
      if (notifi) {
        await this.notificationService.updateNotificationMetadataContent(
          notifi.id,
          InvitationStatus.ACCEPTED,
        );
      }
      return {
        success: true,
        message: 'Bạn đã gia nhập Workspace này trước đó rồi',
        workspaceId: invitation.workspaceId,
        slug: workspaceDetail.slug,
      };
    }

    if (
      invitation.status === InvitationStatus.EXPIRED ||
      new Date() > invitation.expiresAt
    ) {
      invitation.status = InvitationStatus.EXPIRED;
      await this.invitationRepository.save(invitation);
      throw new BadRequestException('Lời mời này đã hết hạn');
    }

    // 3. Kiểm tra đã là thành viên chưa
    const existingMember = await this.memberRepository.findOne({
      where: {
        workspaceId: invitation.workspaceId,
        userId: user.id,
      },
    });

    if (existingMember) {
      invitation.status = InvitationStatus.ACCEPTED;
      await this.invitationRepository.save(invitation);
      if (notifi) {
        await this.notificationService.updateNotificationMetadataContent(
          notifi.id,
          InvitationStatus.ACCEPTED,
        );
      }

      return {
        success: true,
        message: 'Bạn đã là thành viên của Workspace này',
        workspaceId: invitation.workspaceId,
        slug: workspaceDetail.slug,
      };
    }

    // 4 & 5. Tạo thành viên + cập nhật lời mời
    const newMember = this.memberRepository.create({
      workspaceId: invitation.workspaceId,
      userId: user.id,
      role: invitation.role,
    });
    await this.memberRepository.save(newMember);

    invitation.status = InvitationStatus.ACCEPTED;
    await this.invitationRepository.save(invitation);

    // 6. Bắn thông báo cho người mời
    if (invitation.inviterId && invitation.inviterId !== user.id) {
      const userName = user.name || user.email;
      await this.notificationService.createNotificationForScope({
        senderId: user.id,
        type: NotificationType.WORKSPACE_ACTIVITY,
        scope: NotificationScope.DIRECT,
        specificUserId: invitation.inviterId,
        workspaceId: invitation.workspaceId,
        metadata: {
          customTitle: `${userName} đã chấp nhận lời mời tham gia Workspace '${workspaceDetail.name}'`,
          acceptedUserId: user.id,
          content: InvitationStatus.ACCEPTED,
        },
      });
    }

    // 7. Cập nhật metadata cho thông báo lời mời gốc nếu tồn tại
    if (notifi) {
      await this.notificationService.updateNotificationMetadataContent(
        notifi.id,
        InvitationStatus.ACCEPTED,
      );
    }

    return {
      success: true,
      message: 'Gia nhập Workspace thành công',
      workspaceId: invitation.workspaceId,
      slug: workspaceDetail.slug,
    };
  }

  async refuseInvitation(token: string, user: User) {
    // 1. Tìm thông tin lời mời & workspace trước
    const invitation = await this.invitationRepository.findOne({
      where: { token },
    });

    if (!invitation) {
      throw new NotFoundException('Lời mời không tồn tại hoặc đã bị xóa');
    }

    const workspaceDetail = await this.workspaceRepository.findOne({
      where: { id: invitation.workspaceId },
    });

    if (!workspaceDetail) {
      throw new NotFoundException('Workspace không tồn tại');
    }

    const notifi =
      await this.notificationService.findNotificationByTokenJsonb(token);

    // 2. Kiểm tra trạng thái lời mời
    if (invitation.status === InvitationStatus.ACCEPTED) {
      if (notifi) {
        await this.notificationService.updateNotificationMetadataContent(
          notifi.id,
          InvitationStatus.ACCEPTED,
        );
      }
      throw new BadRequestException(
        'Bạn đã chấp nhận lời mời này trước đó rồi, không thể từ chối',
      );
    }

    if (invitation.status === InvitationStatus.DECLINED) {
      if (notifi) {
        await this.notificationService.updateNotificationMetadataContent(
          notifi.id,
          InvitationStatus.DECLINED,
        );
      }
      return {
        success: true,
        message: 'Bạn đã từ chối lời mời này trước đó rồi',
        workspaceId: invitation.workspaceId,
        slug: workspaceDetail.slug,
      };
    }

    if (
      invitation.status === InvitationStatus.EXPIRED ||
      new Date() > invitation.expiresAt
    ) {
      invitation.status = InvitationStatus.EXPIRED;
      await this.invitationRepository.save(invitation);
      throw new BadRequestException('Lời mời này đã hết hạn');
    }

    // 3. Đánh dấu lời mời đã bị từ chối (không thêm vào workspace_members)
    invitation.status = InvitationStatus.DECLINED;
    await this.invitationRepository.save(invitation);

    // 4. Bắn thông báo cho người gửi lời mời (INVITER)
    if (invitation.inviterId && invitation.inviterId !== user.id) {
      const userName = user.name || user.email;
      await this.notificationService.createNotificationForScope({
        senderId: user.id,
        type: NotificationType.WORKSPACE_ACTIVITY,
        scope: NotificationScope.DIRECT,
        specificUserId: invitation.inviterId,
        workspaceId: invitation.workspaceId,
        metadata: {
          customTitle: `${userName} đã từ chối lời mời tham gia Workspace '${workspaceDetail.name}'`,
          declinedUserId: user.id,
          content: InvitationStatus.DECLINED,
        },
      });
    }

    // 5. Cập nhật metadata cho thông báo lời mời gốc nếu tồn tại
    if (notifi) {
      await this.notificationService.updateNotificationMetadataContent(
        notifi.id,
        InvitationStatus.DECLINED,
      );
    }

    return {
      success: true,
      message: 'Đã từ chối lời mời tham gia Workspace',
      workspaceId: invitation.workspaceId,
      slug: workspaceDetail.slug,
    };
  }

  /**
   * Cập nhật mốc thời gian xem mới nhất cho thành viên trong workspace
   */
  async getUnreadWorkspaceIds(userId: string): Promise<string[]> {
    // 1. Lấy danh sách tất cả các workspace mà user này tham gia
    const members = await this.memberRepository.find({
      where: { userId },
    });

    const unreadIds: string[] = [];

    for (const member of members) {
      // 2. Tìm tin nhắn mới nhất trong workspace này
      const latestMessage = await this.messageRepository.findOne({
        where: { workspaceId: member.workspaceId },
        order: { createdAt: 'DESC' },
      });

      // 3. Điều kiện để tính là chưa đọc:
      // - Workspace có tin nhắn
      // - Tin nhắn đó KHÔNG phải do chính user này gửi
      // - Thời gian tin nhắn mới hơn mốc lastReadAt (hoặc lastReadAt là null mà đã có tin nhắn)
      if (latestMessage && latestMessage.senderId !== userId) {
        const lastReadTime = member.lastReadAt
          ? new Date(member.lastReadAt).getTime()
          : 0;
        const messageTime = new Date(latestMessage.createdAt).getTime();

        if (messageTime > lastReadTime) {
          unreadIds.push(member.workspaceId);
        }
      }
    }

    return unreadIds;
  }

  async updateLastRead(
    workspaceId: string,
    userId: string,
  ): Promise<WorkspaceMember> {
    const member = await this.memberRepository.findOne({
      where: { workspaceId, userId },
    });

    if (!member) {
      throw new NotFoundException(
        'Không tìm thấy thành viên trong workspace này',
      );
    }

    member.lastReadAt = new Date(); // Ghi nhận thời điểm hiện tại
    return await this.memberRepository.save(member);
  }

  async acceptJoinRequest(token: string, owner: User) {
    // 1. Tìm yêu cầu theo token
    const joinRequest = await this.invitationRepository.findOne({
      where: { token },
    });

    if (!joinRequest) {
      throw new NotFoundException('Không tìm thấy yêu cầu tham gia này');
    }

    if (joinRequest.status !== InvitationStatus.PENDING) {
      throw new BadRequestException(
        'Yêu cầu tham gia này đã được xử lý trước đó',
      );
    }

    if (joinRequest.expiresAt < new Date()) {
      throw new BadRequestException('Yêu cầu tham gia đã hết hạn');
    }

    // 2. Kiểm tra quyền: người duyệt phải là OWNER của Workspace này
    const ownerMember = await this.memberRepository.findOne({
      where: {
        workspaceId: joinRequest.workspaceId,
        userId: owner.id,
        role: WorkspaceRole.OWNER, // ⚠️ Đổi thành roleWorkspace nếu Entity của bạn đặt tên vậy
      },
    });

    if (!ownerMember) {
      throw new ForbiddenException(
        'Chỉ chủ sở hữu (Owner) của Workspace mới có quyền duyệt yêu cầu này',
      );
    }

    const workspace = await this.getWorkspaceById(joinRequest.workspaceId);

    // 3. Tìm tài khoản người gửi yêu cầu
    const requester = await this.userRepository.findOne({
      where: { email: joinRequest.email },
    });

    if (!requester) {
      throw new NotFoundException('Không tìm thấy tài khoản người yêu cầu');
    }

    // 4. Thêm thành viên vào Workspace nếu chưa có
    const existingMember = await this.memberRepository.findOne({
      where: {
        workspaceId: joinRequest.workspaceId,
        userId: requester.id,
      },
    });

    if (!existingMember) {
      const newMember = this.memberRepository.create({
        workspaceId: joinRequest.workspaceId,
        userId: requester.id,
        role: joinRequest.role ?? WorkspaceRole.MEMBER_WORKSPACE,
      });
      await this.memberRepository.save(newMember);
    }

    // 5. Cập nhật trạng thái yêu cầu thành ACCEPTED
    joinRequest.status = InvitationStatus.ACCEPTED;
    await this.invitationRepository.save(joinRequest);

    // 6. Gửi thông báo realtime cho người yêu cầu biết đã được duyệt
    await this.notificationService.createNotificationForScope({
      senderId: owner.id,
      type: NotificationType.SYSTEM,
      scope: NotificationScope.DIRECT,
      specificUserId: requester.id,
      workspaceId: workspace.id,
      title: `Yêu cầu tham gia Workspace '${workspace.name}' của bạn đã được chấp nhận`,
      metadata: {
        workspaceName: workspace.name,
        ownerName: owner.name || owner.email,
        status: 'ACCEPTED',
      },
    });

    return {
      success: true,
      message: `Đã chấp nhận ${requester.name || requester.email} tham gia Workspace '${workspace.name}'`,
    };
  }

  /**
   * Workspace Owner TỪ CHỐI yêu cầu tham gia của member
   */
  async refuseJoinRequest(token: string, owner: User) {
    // 1. Tìm yêu cầu theo token
    const joinRequest = await this.invitationRepository.findOne({
      where: { token },
    });

    if (!joinRequest) {
      throw new NotFoundException('Không tìm thấy yêu cầu tham gia này');
    }

    if (joinRequest.status !== InvitationStatus.PENDING) {
      throw new BadRequestException(
        'Yêu cầu tham gia này đã được xử lý trước đó',
      );
    }

    // 2. Kiểm tra quyền: người từ chối phải là OWNER của Workspace này
    const ownerMember = await this.memberRepository.findOne({
      where: {
        workspaceId: joinRequest.workspaceId,
        userId: owner.id,
        role: WorkspaceRole.OWNER, // ⚠️ Đổi thành roleWorkspace nếu Entity của bạn đặt tên vậy
      },
    });

    if (!ownerMember) {
      throw new ForbiddenException(
        'Chỉ chủ sở hữu (Owner) của Workspace mới có quyền từ chối yêu cầu này',
      );
    }

    const workspace = await this.getWorkspaceById(joinRequest.workspaceId);

    // 3. Cập nhật trạng thái yêu cầu thành bị từ chối
    // ⚠️ Kiểm tra enum InvitationStatus của bạn dùng DECLINED, REJECTED hay REFUSED
    joinRequest.status = InvitationStatus.DECLINED;
    await this.invitationRepository.save(joinRequest);

    // 4. Tìm người yêu cầu để gửi thông báo phản hồi
    const requester = await this.userRepository.findOne({
      where: { email: joinRequest.email },
    });

    if (requester) {
      await this.notificationService.createNotificationForScope({
        senderId: owner.id,
        type: NotificationType.SYSTEM,
        scope: NotificationScope.DIRECT,
        specificUserId: requester.id,
        workspaceId: workspace.id,
        title: `Yêu cầu tham gia Workspace '${workspace.name}' của bạn đã bị từ chối`,
        metadata: {
          workspaceName: workspace.name,
          ownerName: owner.name || owner.email,
          status: 'DECLINED',
        },
      });
    }

    return {
      success: true,
      message: `Đã từ chối yêu cầu tham gia Workspace '${workspace.name}'`,
    };
  }
}
