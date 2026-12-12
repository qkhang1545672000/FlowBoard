/* eslint-disable @typescript-eslint/no-unsafe-argument */
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository } from 'typeorm';
import { Board } from './entities/board.entity';
import { BoardMember } from './entities/board-member.entity';
import { CreateBoardDto } from './dto/create-board.dto';
import { UpdateBoardDto } from '../column/dto/update-board.dto';
import { BoardMemberRole } from 'src/shared/types/BoardMemberRole.enum';
import { WorkspaceMember } from '../workspace/entities/workspace-member.entity';
import {
  calculateDynamicProgress,
  calculateTimeRemaining,
} from 'src/shared/helpers/caculaterDate';
import { TaskMember } from '../task/entities/task-member.entity';
import { ActivityLogService } from '../activity-log/activity-log.service';
import { ActivityLog } from '../activity-log/entities/activity-log.entity';
import { SubTaskStatus } from 'src/shared/types/sub-task-status.enum';
import { SubTask, SubTaskSource } from '../sub-task/entities/sub-task.entity';
import { WorkspaceService } from '../workspace/workspace.service';
import { WorkspaceRole } from 'src/shared/types/workspace-role.enum';

@Injectable()
export class BoardService {
  constructor(
    @InjectRepository(Board)
    private readonly boardRepository: Repository<Board>,
    @InjectRepository(BoardMember)
    private readonly boardMemberRepository: Repository<BoardMember>,
    @InjectRepository(TaskMember)
    private readonly taskMemberRepository: Repository<TaskMember>,
    @InjectRepository(ActivityLog)
    private readonly activityLogRepository: Repository<ActivityLog>,
    @InjectRepository(SubTask)
    private readonly subTaskRepository: Repository<SubTask>,
    @InjectRepository(WorkspaceMember)
    private readonly workspaceMemberRepository: Repository<WorkspaceMember>,
    private readonly dataSource: DataSource,
    private readonly activityLogService: ActivityLogService,

    private readonly workspaceService: WorkspaceService,
  ) {}

  /**
   * Tạo mới 1 Board và tự động thêm User tạo vào làm ADMIN của Board đó
   */
  async isCheckMemberBoard(boardId: string, userId: string): Promise<boolean> {
    const member = await this.boardMemberRepository.findOne({
      where: { boardId, userId },
    });

    return !!member; // Trả về true nếu là thành viên, ngược lại trả về false
  }

  async create(createBoardDto: CreateBoardDto, currentUserId: string) {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      // 0. Kiểm tra quyền tạo Board: chỉ Workspace Owner hoặc Workspace Leader mới được phép tạo
      const creatorWsMember = await queryRunner.manager.findOne(
        WorkspaceMember,
        {
          where: {
            workspaceId: createBoardDto.workspaceId,
            userId: currentUserId,
          },
        },
      );

      const allowedCreatorRoles = [
        WorkspaceRole.OWNER,
        WorkspaceRole.LEADER_WORKSPACE,
      ];
      if (
        !creatorWsMember ||
        !allowedCreatorRoles.includes(creatorWsMember.role)
      ) {
        throw new ForbiddenException(
          'Chỉ Workspace Owner hoặc Workspace Leader mới có quyền tạo Board',
        );
      }

      // Kiểm tra slug đã tồn tại trong workspace này chưa
      const existingBoard = await queryRunner.manager.findOne(Board, {
        where: {
          slug: createBoardDto.slug,
          workspaceId: createBoardDto.workspaceId,
        },
      });

      if (existingBoard) {
        throw new ConflictException('tên đặt đã tồn tại hãy đặt tên khác');
      }

      // 1. Tạo và lưu Board
      const board = queryRunner.manager.create(Board, {
        title: createBoardDto.title,
        description: createBoardDto.description,
        workspaceId: createBoardDto.workspaceId,
        slug: createBoardDto.slug,
        ...(createBoardDto.startDate && {
          startDate: new Date(createBoardDto.startDate),
        }),
        ...(createBoardDto.dueDate && {
          dueDate: new Date(createBoardDto.dueDate),
        }),
      });
      const savedBoard = await queryRunner.manager.save(board);

      // 2. Gom toàn bộ ID cần tra cứu trong Workspace (memberIds + ownerId + leaderId) để quy đổi chuẩn về userId
      const rawCandidateIds = [
        ...(createBoardDto.memberIds || []),
        ...(createBoardDto.ownerId ? [createBoardDto.ownerId] : []),
        ...(createBoardDto.leaderId ? [createBoardDto.leaderId] : []),
      ];
      const uniqueCandidateIds = Array.from(new Set(rawCandidateIds));

      let workspaceMembers: WorkspaceMember[] = [];
      if (uniqueCandidateIds.length > 0) {
        workspaceMembers = await queryRunner.manager.find(WorkspaceMember, {
          where: [
            {
              id: In(uniqueCandidateIds),
              workspaceId: createBoardDto.workspaceId,
            },
            {
              userId: In(uniqueCandidateIds),
              workspaceId: createBoardDto.workspaceId,
            },
          ],
        });
      }

      // Tập hợp userId thuộc danh sách thành viên được chọn tham gia Board
      const selectedMemberIds = new Set(createBoardDto.memberIds || []);
      const selectedMemberUserIds = new Set<string>();
      for (const wsMember of workspaceMembers) {
        if (
          selectedMemberIds.has(wsMember.id) ||
          selectedMemberIds.has(wsMember.userId)
        ) {
          selectedMemberUserIds.add(wsMember.userId);
        }
      }

      // 3. Quy đổi ownerId (do FE gửi, mặc định fallback về currentUserId) và leaderId về userId chuẩn
      const rawOwnerId = createBoardDto.ownerId || currentUserId;
      const matchedOwner = workspaceMembers.find(
        (m) => m.id === rawOwnerId || m.userId === rawOwnerId,
      );
      const ownerUserId = matchedOwner?.userId ?? rawOwnerId;

      // Nếu FE không chọn leader khác thì coi leader trùng với ownerUserId
      const rawLeaderId = createBoardDto.leaderId || ownerUserId;
      const matchedLeader = workspaceMembers.find(
        (m) => m.id === rawLeaderId || m.userId === rawLeaderId,
      );
      const leaderUserId = matchedLeader?.userId ?? rawLeaderId;

      const isSameOwnerAndLeader = ownerUserId === leaderUserId;

      // 4. Phân bổ vai trò trong Board bằng Map<userId, BoardMemberRole>
      const userRoleMap = new Map<string, BoardMemberRole>();

      // Gán BOARD_MEMBER cho các thành viên được chọn tham gia Board
      for (const userId of selectedMemberUserIds) {
        userRoleMap.set(userId, BoardMemberRole.BOARD_MEMBER);
      }

      // Nếu owner và leader là 2 người khác nhau: gán BOARD_LEADER cho leaderUserId
      // Nếu owner === leader: không gán BOARD_LEADER riêng vì người này sẽ là OWNER
      if (!isSameOwnerAndLeader && leaderUserId) {
        userRoleMap.set(leaderUserId, BoardMemberRole.BOARD_LEADER);
      }

      // Mặc định ownerUserId luôn mang vai trò OWNER (nếu owner === leader thì vẫn là OWNER)
      userRoleMap.set(ownerUserId, BoardMemberRole.OWNER);

      // 5. Chuyển Map thành danh sách Entity BoardMember và lưu vào DB
      const boardMembersToSave = Array.from(userRoleMap.entries()).map(
        ([userId, role]) =>
          queryRunner.manager.create(BoardMember, {
            boardId: savedBoard.id,
            userId,
            role,
          }),
      );

      if (boardMembersToSave.length > 0) {
        await queryRunner.manager.save(BoardMember, boardMembersToSave);
      }

      await queryRunner.commitTransaction();
      return savedBoard;
    } catch (err) {
      await queryRunner.rollbackTransaction();
      throw err;
    } finally {
      await queryRunner.release();
    }
  }

  async getBoardSubTaskEvaluation(boardId: string, userId: string) {
    // 1. Kiểm tra quyền truy cập Board
    const board = await this.boardRepository.findOne({
      where: {
        id: boardId,
        workspace: {
          members: {
            userId,
          },
        },
      },
      select: {
        id: true,
        title: true,
        workspaceId: true,
      },
    });

    if (!board) {
      throw new NotFoundException(
        'Board không tồn tại hoặc bạn không có quyền truy cập',
      );
    }

    // 2. Truy vấn 1 lần duy nhất toàn bộ SubTask + Task + Column + Assignee + ReviewedBy + Files của Board
    const subTasks = await this.subTaskRepository
      .createQueryBuilder('subTask')
      .innerJoinAndSelect('subTask.task', 'task')
      .innerJoin('task.column', 'column')
      .addSelect(['column.id', 'column.title'])
      .leftJoinAndSelect('subTask.assignee', 'assignee')
      .leftJoinAndSelect('subTask.assignedBy', 'assignedBy')
      .leftJoinAndSelect('subTask.reviewedBy', 'reviewedBy')
      .leftJoinAndSelect('subTask.files', 'file')
      .leftJoinAndSelect('file.uploadedBy', 'uploadedBy')
      .where('column.boardId = :boardId', { boardId })
      .andWhere('task.deletedAt IS NULL')
      .andWhere('column.deletedAt IS NULL')
      .orderBy('column.position', 'ASC')
      .addOrderBy('task.position', 'ASC')
      .addOrderBy('subTask.updatedAt', 'DESC')
      .addOrderBy('file.createdAt', 'ASC')
      .getMany();

    const now = Date.now();

    // 3. Chuẩn hóa từng SubTask kèm ngữ cảnh Task, Column và lời nhận xét hiện có
    const entries = subTasks.map((st) => {
      const files = st.files ?? [];
      const dueMs = st.dueDate ? new Date(st.dueDate).getTime() : null;
      const isOverdue =
        dueMs !== null && now >= dueMs && st.status !== SubTaskStatus.PASSED;

      return {
        id: st.id,
        title: st.title,
        status: st.status,
        source: st.source,
        feedback: st.feedback ?? null,
        reviewedAt: st.reviewedAt ?? null,
        startDate: st.startDate ?? null,
        dueDate: st.dueDate ?? null,
        isOverdue,
        task: {
          id: st.task.id,
          title: st.task.title,
          columnId: st.task.columnId,
          columnTitle:
            (st.task as { column?: { title?: string } }).column?.title ?? '',
        },
        assignee: st.assignee
          ? {
              id: st.assignee.id,
              name: st.assignee.name,
              email: st.assignee.email,
              image: st.assignee.image,
            }
          : null,
        assignedBy: st.assignedBy
          ? {
              id: st.assignedBy.id,
              name: st.assignedBy.name,
              email: st.assignedBy.email,
            }
          : null,
        reviewedBy: st.reviewedBy
          ? {
              id: st.reviewedBy.id,
              name: st.reviewedBy.name,
              email: st.reviewedBy.email,
            }
          : null,
        fileCount: files.length,
        files,
      };
    });

    // 4. Phân loại đúng các nhóm phục vụ đánh giá
    const all = entries;
    const required = entries.filter(
      (e) => e.source === SubTaskSource.BOARD_REQUIRED,
    );
    const taskLeaderCreated = entries.filter(
      (e) => e.source === SubTaskSource.TASK_LEADER,
    );
    const reviewRequested = entries.filter(
      (e) => e.status === SubTaskStatus.REVIEW_REQUESTED,
    );
    const passed = entries.filter((e) => e.status === SubTaskStatus.PASSED);
    const failed = entries.filter((e) => e.status === SubTaskStatus.FAILED);

    // 5. Gom file minh chứng theo từng Task -> từng SubTask
    const taskFileMap = new Map<
      string,
      {
        taskId: string;
        taskTitle: string;
        columnTitle: string;
        totalFiles: number;
        subTasks: Array<{
          subTaskId: string;
          subTaskTitle: string;
          status: SubTaskStatus;
          source: SubTaskSource;
          feedback: string | null;
          reviewedAt: Date | null;
          reviewedBy: {
            id: string;
            name: string;
            email: string;
          } | null;
          assigneeName: string | null;
          files: (typeof entries)[number]['files'];
        }>;
      }
    >();

    let totalFiles = 0;

    for (const item of entries) {
      totalFiles += item.fileCount;
      if (item.fileCount === 0) continue;

      if (!taskFileMap.has(item.task.id)) {
        taskFileMap.set(item.task.id, {
          taskId: item.task.id,
          taskTitle: item.task.title,
          columnTitle: item.task.columnTitle,
          totalFiles: 0,
          subTasks: [],
        });
      }

      const group = taskFileMap.get(item.task.id)!;
      group.totalFiles += item.fileCount;
      group.subTasks.push({
        subTaskId: item.id,
        subTaskTitle: item.title,
        status: item.status,
        source: item.source,
        feedback: item.feedback,
        reviewedAt: item.reviewedAt,
        reviewedBy: item.reviewedBy,
        assigneeName: item.assignee?.name ?? null,
        files: item.files,
      });
    }

    return {
      board: {
        id: board.id,
        title: board.title,
        workspaceId: board.workspaceId,
      },
      counts: {
        all: all.length,
        required: required.length,
        taskLeaderCreated: taskLeaderCreated.length,
        reviewRequested: reviewRequested.length,
        passed: passed.length,
        failed: failed.length,
        totalFiles,
      },
      buckets: {
        all,
        required,
        taskLeaderCreated,
        reviewRequested,
        passed,
        failed,
      },
      filesByTask: Array.from(taskFileMap.values()),
    };
  }

  /**
   * Lấy danh sách các Board theo workspaceId
   */
  async findAllByWorkspace(workspaceId: string) {
    return this.boardRepository.find({
      where: { workspaceId },
      order: {
        createdAt: 'DESC',
        columns: {
          position: 'ASC',
          tasks: {
            position: 'ASC',
          },
        },
      },
      relations: {
        columns: {
          tasks: {
            members: true,
            labels: true,
          },
        },
      },
      select: {
        id: true,
        title: true,
        background: true,
        columns: {
          id: true,
          title: true,
          lock_type: true,
          position: true,
          tasks: {
            id: true,
            title: true,
            dueDate: true,
            members: {
              id: true,
              user: {
                image: true,
                name: true,
              },
            },
            labels: {
              id: true,
              title: true,
              color: true,
            },
          },
        },
      },
    });
  }

  /**
   * Lấy chi tiết 1 Board cùng danh sách Columns và Members
   */
  async findBoardByID(boardId: string, userId: string) {
    const board = await this.boardRepository.findOne({
      where: {
        id: boardId,
        workspace: {
          members: {
            userId: userId,
          },
        },
      },
      relations: {
        workspace: {
          members: true,
        },
        members: {
          user: true,
        },
        columns: {
          tasks: {
            members: {
              user: true,
            },
            labels: true,
          },
        },
      },
    });

    if (!board) {
      throw new NotFoundException(
        'Board không tồn tại hoặc bạn không có quyền truy cập',
      );
    }
    const isCheckWorkspaceOwnerOrLeader =
      await this.workspaceService.checkIsOwnOrLeaderWorkspace(
        board.workspace.id,
        userId,
      );
    const isCheckMemberBoards = await this.isCheckMemberBoard(boardId, userId);
    const isPermission = isCheckWorkspaceOwnerOrLeader || isCheckMemberBoards;

    if (!isPermission) {
      throw new ForbiddenException(
        'Bạn không phải là thành viên của board này nên không có quyền thực hiện thao tác.',
      );
    }

    const now = new Date().getTime();

    if (board.columns) {
      board.columns.sort((a, b) => (a.position ?? 0) - (b.position ?? 0));

      for (const column of board.columns) {
        if (column.tasks) {
          column.tasks.sort((a, b) => (a.position ?? 0) - (b.position ?? 0));

          for (const task of column.tasks) {
            (task as any).progress = calculateDynamicProgress(
              task.startDate,
              task.dueDate,
            );

            (task as any).timeRemaining = calculateTimeRemaining(
              task.startDate,
              task.dueDate,
            );

            if (task.dueDate) {
              const endTime = new Date(task.dueDate).getTime();

              if (now >= endTime && !task.isCompleted) {
                const existingLog = await this.activityLogRepository.findOne({
                  where: {
                    entityId: task.id,
                    action: 'TASK_OVERDUE',
                  },
                });

                if (!existingLog) {
                  this.activityLogService
                    .create(userId, {
                      boardId: board.id,
                      action: 'TASK_OVERDUE',
                      entityType: 'TASK',
                      entityId: task.id,
                      details: {
                        title: task.title,
                        dueDate: task.dueDate,
                      },
                    })
                    .catch((err) => {
                      console.error('Lỗi ghi activity log quá hạn:', err);
                    });
                }
              }
            }
          }
        }
      }
    }

    return board;
  }

  /**
   * Cập nhật thông tin Board
   */
  async update(id: string, updateBoardDto: UpdateBoardDto) {
    const { memberIds, leaderId, ownerId, ...boardData } = updateBoardDto;

    const board = await this.boardRepository.findOne({
      where: { id },
      relations: {
        members: true,
      },
    });

    if (!board) {
      throw new NotFoundException('Không tìm thấy Board để cập nhật');
    }

    // Xác định owner hiện tại của board (ưu tiên ownerId gửi lên nếu có, nếu không giữ owner cũ trên board)
    const currentOwnerId = ownerId;

    Object.assign(board, boardData);
    await this.boardRepository.save(board);

    const resolveMemberRole = (userId: string): BoardMemberRole => {
      // Nếu vừa là owner hiện tại vừa được chọn làm leader -> ưu tiên giữ vai trò OWNER
      if (currentOwnerId && userId === currentOwnerId) {
        return BoardMemberRole.OWNER;
      }
      if (leaderId && userId === leaderId) {
        return BoardMemberRole.BOARD_LEADER;
      }
      return BoardMemberRole.BOARD_MEMBER;
    };

    if (memberIds && Array.isArray(memberIds)) {
      // Đảm bảo owner hiện tại luôn nằm trong danh sách thành viên nếu memberIds được truyền lên
      const effectiveMemberIds =
        currentOwnerId && !memberIds.includes(currentOwnerId)
          ? [currentOwnerId, ...memberIds]
          : memberIds;

      const existingMembers = board.members || [];
      const existingUserIds = existingMembers.map((m) => m.userId);

      const userIdsToRemove = existingUserIds.filter(
        (userId) => !effectiveMemberIds.includes(userId),
      );

      if (userIdsToRemove.length > 0) {
        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        const assignedTaskCount = await this.taskMemberRepository
          .createQueryBuilder('tm')
          .innerJoin('tm.task', 'task')
          .innerJoin('task.column', 'column')
          .where('column.boardId = :boardId', { boardId: id })
          .andWhere('tm.userId IN (:...userIdsToRemove)', { userIdsToRemove })
          .getCount();

        if (assignedTaskCount > 0) {
          throw new BadRequestException(
            'Không thể xóa thành viên đang tham gia task trong board. Vui lòng gỡ họ khỏi các task trước khi xóa khỏi board.',
          );
        }

        await this.boardMemberRepository.delete({
          boardId: id,
          userId: In(userIdsToRemove),
        });
      }

      const userIdsToAdd = effectiveMemberIds.filter(
        (userId) => !existingUserIds.includes(userId),
      );

      if (userIdsToAdd.length > 0) {
        const newBoardMembers = userIdsToAdd.map((userId) => {
          return this.boardMemberRepository.create({
            boardId: id,
            userId: userId,
            role: resolveMemberRole(userId),
          });
        });
        await this.boardMemberRepository.save(newBoardMembers);
      }

      for (const member of existingMembers) {
        if (!userIdsToRemove.includes(member.userId)) {
          const targetRole = resolveMemberRole(member.userId);

          if (member.role !== targetRole) {
            member.role = targetRole;
            await this.boardMemberRepository.save(member);
          }
        }
      }
    }

    return this.boardRepository.findOne({
      where: { id },
      relations: {
        members: {
          user: true,
        },
      },
    });
  }

  async getListMemberProject(boardId: string) {
    const board = await this.boardRepository.findOne({
      where: { id: boardId },
      relations: {
        members: {
          user: true,
        },
      },
      select: {
        id: true,
        title: true,
        members: {
          id: true,
          role: true,
          user: {
            id: true,
            name: true,
            email: true,
            image: true,
          },
        },
      },
    });

    if (!board) {
      throw new NotFoundException(`Không tìm thấy Board với ID: ${boardId}`);
    }

    const members = (board.members || []).map((bm) => ({
      memberId: bm.id,
      role: bm.role,
      ...bm.user,
    }));

    return {
      boardId: board.id,
      boardTitle: board.title,
      total: members.length,
      members,
    };
  }

  /**
   * Xóa Board theo ID
   */
  async remove(id: string, userId: string) {
    const board = await this.findBoardByID(id, userId);
    await this.boardRepository.remove(board);
    return { success: true, message: 'Đã xóa Board thành công' };
  }

  async checkIsOwnOrLeader(boardId: string, userId: string): Promise<boolean> {
    const member = await this.boardMemberRepository.findOne({
      where: {
        boardId,
        userId,
        role: In([BoardMemberRole.OWNER, BoardMemberRole.BOARD_LEADER]),
      },
    });

    return !!member;
  }

  async getUserInBoardMember(id: string) {
    try {
      const member = await this.boardMemberRepository.findOne({
        where: {
          id,
        },
      });
      return member;
    } catch (error) {
      console.log('lỗi của getUserInBoardMember ', error);
    }
  }

  async getApproachingOverdueTasks(userId: string, days = 3) {
    const safeDays = Number.isFinite(days) && days > 0 ? days : 3;
    const now = new Date();
    const deadlineLimit = new Date(
      now.getTime() + safeDays * 24 * 60 * 60 * 1000,
    );

    const wsMembers = await this.workspaceMemberRepository
      .createQueryBuilder('wm')
      .where('wm.userId = :userId', { userId })
      .andWhere('LOWER(wm.role::text) IN (:...wsRoles)', {
        wsRoles: [
          'owner',
          'workspace_owner',
          'leader_workspace',
          'workspace_leader',
        ],
      })
      .getMany();

    const privilegedWorkspaceIds = Array.from(
      new Set(wsMembers.map((wm) => wm.workspaceId)),
    );

    const boardMembers = await this.boardMemberRepository
      .createQueryBuilder('bm')
      .where('bm.userId = :userId', { userId })
      .andWhere('LOWER(bm.role::text) IN (:...boardRoles)', {
        boardRoles: ['owner', 'board_leader', 'leader'],
      })
      .getMany();

    const privilegedBoardIdsFromRole = Array.from(
      new Set(boardMembers.map((bm) => bm.boardId)),
    );

    if (
      privilegedWorkspaceIds.length === 0 &&
      privilegedBoardIdsFromRole.length === 0
    ) {
      return [];
    }

    const qb = this.boardRepository
      .createQueryBuilder('board')
      .innerJoinAndSelect('board.workspace', 'workspace')
      .innerJoinAndSelect('board.columns', 'column')
      .innerJoinAndSelect('column.tasks', 'task')
      .leftJoinAndSelect('task.members', 'taskMember')
      .leftJoinAndSelect('taskMember.user', 'memberUser')
      .leftJoinAndSelect('task.labels', 'label')
      .where('board.deletedAt IS NULL')
      .andWhere('column.deletedAt IS NULL')
      .andWhere('task.deletedAt IS NULL')
      .andWhere('task.isCompleted = :isCompleted', { isCompleted: false })
      .andWhere('task.dueDate IS NOT NULL')
      .andWhere('task.dueDate <= :deadlineLimit', { deadlineLimit });

    if (
      privilegedWorkspaceIds.length > 0 &&
      privilegedBoardIdsFromRole.length > 0
    ) {
      qb.andWhere(
        '(board.workspaceId IN (:...wsIds) OR board.id IN (:...boardIds))',
        {
          wsIds: privilegedWorkspaceIds,
          boardIds: privilegedBoardIdsFromRole,
        },
      );
    } else if (privilegedWorkspaceIds.length > 0) {
      qb.andWhere('board.workspaceId IN (:...wsIds)', {
        wsIds: privilegedWorkspaceIds,
      });
    } else {
      qb.andWhere('board.id IN (:...boardIds)', {
        boardIds: privilegedBoardIdsFromRole,
      });
    }

    qb.orderBy('task.dueDate', 'ASC');

    const boards = await qb.getMany();

    const result = [];
    const nowMs = now.getTime();

    for (const board of boards) {
      for (const column of board.columns || []) {
        for (const task of column.tasks || []) {
          if (!task.dueDate) continue;

          const dueMs = new Date(task.dueDate).getTime();
          const isOverdue = dueMs <= nowMs;
          const diffMs = Math.abs(dueMs - nowMs);

          const totalSeconds = Math.floor(diffMs / 1000);
          const remainingMinutes = Math.floor(diffMs / (1000 * 60));
          const remainingSeconds = Math.floor((diffMs % (1000 * 60)) / 1000);
          const remainingHours = Math.ceil(diffMs / (1000 * 60 * 60));
          const remainingDays = Math.max(
            1,
            Math.ceil(diffMs / (1000 * 60 * 60 * 24)),
          );

          const prefix = isOverdue ? 'Quá hạn' : 'Còn';
          let remainingText = '';

          if (diffMs < 60 * 1000) {
            remainingText = `${prefix} ${remainingSeconds} giây`;
          } else if (diffMs < 60 * 60 * 1000) {
            remainingText =
              remainingSeconds > 0
                ? `${prefix} ${remainingMinutes} phút ${remainingSeconds} giây`
                : `${prefix} ${remainingMinutes} phút`;
          } else if (diffMs < 24 * 60 * 60 * 1000) {
            const hoursExact = Math.floor(diffMs / (1000 * 60 * 60));
            const minsInHour = Math.floor(
              (diffMs % (1000 * 60 * 60)) / (1000 * 60),
            );
            remainingText =
              minsInHour > 0
                ? `${prefix} ${hoursExact} giờ ${minsInHour} phút`
                : `${prefix} ${hoursExact} giờ`;
          } else {
            const daysExact = Math.floor(diffMs / (1000 * 60 * 60 * 24));
            const hoursInDay = Math.floor(
              (diffMs % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60),
            );
            remainingText =
              hoursInDay > 0
                ? `${prefix} ${daysExact} ngày ${hoursInDay} giờ`
                : `${prefix} ${daysExact} ngày`;
          }

          result.push({
            id: task.id,
            title: task.title,
            description: task.description,
            priority: task.priority,
            dueDate: task.dueDate,
            isCompleted: task.isCompleted,
            isOverdue,
            statusType: isOverdue ? 'overdue' : 'approaching',
            totalSeconds,
            remainingMinutes,
            remainingSeconds,
            remainingHours,
            remainingDays,
            remainingText,
            urgentLevel: isOverdue || remainingHours <= 24 ? 'high' : 'medium',
            workspace: {
              id: board.workspace?.id ?? board.workspaceId,
              name: board.workspace?.name ?? '',
            },
            board: {
              id: board.id,
              title: board.title,
            },
            column: {
              id: column.id,
              title: column.title,
            },
            labels: task.labels || [],
            members: (task.members || []).map((tm) => ({
              id: tm.id,
              userId: tm.userId,
              role: tm.role,
              user: tm.user
                ? {
                    id: tm.user.id,
                    name: tm.user.name,
                    email: tm.user.email,
                    image: tm.user.image,
                  }
                : null,
            })),
          });
        }
      }
    }

    result.sort(
      // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
      (a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime(),
    );

    // eslint-disable-next-line @typescript-eslint/no-unsafe-return
    return result;
  }
}
