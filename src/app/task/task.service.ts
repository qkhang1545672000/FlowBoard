import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository } from 'typeorm';
import { Task } from './entities/task.entity';
import { CreateTaskDto } from './dto/create-task.dto';
import { UpdateTaskDto } from './dto/update-task.dto';
import { MoveTaskDto } from './dto/move-task.dto';
import { Label } from 'src/app/task/entities/label.entity';
import { ColumnEntity } from '../column/entities/column.entity';

import { BoardService } from '../board/board.service';
import { User } from '../user/entities/user.entity';
import { TaskMember } from './entities/task-member.entity';
import { TaskMemberRole } from 'src/shared/types/TaskMemberRole.enum';
import { ActivityLogService } from '../activity-log/activity-log.service';
import { SubTask } from '../sub-task/entities/sub-task.entity';
import { SubTaskStatus } from 'src/shared/types/sub-task-status.enum';
import { AuthService } from '../auth/auth.service';

@Injectable()
export class TaskService {
  constructor(
    @InjectRepository(Task)
    private readonly taskRepository: Repository<Task>,
    @InjectRepository(Label)
    private readonly labelRepository: Repository<Label>,
    @InjectRepository(ColumnEntity)
    private readonly columnRepository: Repository<ColumnEntity>,
    @InjectRepository(TaskMember)
    private readonly taskMemberRepository: Repository<TaskMember>,

    @InjectRepository(SubTask)
    private readonly subTaskRepository: Repository<SubTask>,

    private readonly boardService: BoardService,
    private readonly authService: AuthService,
    private readonly activityLogService: ActivityLogService,
    private readonly dataSource: DataSource,
  ) {}
  private readonly logger = new Logger(TaskService.name);
  /**
   * 1. THÊM TASK MỚI
   */
  async create(createTaskDto: CreateTaskDto, user: User): Promise<Task> {
    const { labelIds, dueDate, ...taskData } = createTaskDto;

    const lastTask = await this.taskRepository.findOne({
      where: { columnId: taskData.columnId },
      order: { position: 'DESC' },
    });
    const calculatedPosition = lastTask
      ? Number(lastTask.position) + 1000
      : 1000;

    let labels: Label[] = [];
    if (labelIds && labelIds.length > 0) {
      labels = await this.labelRepository.findBy({ id: In(labelIds) });
    }

    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    let savedTaskId: string;
    let savedTaskColumnId: string;

    try {
      const newTask = queryRunner.manager.create(Task, {
        ...taskData,
        dueDate: dueDate ? new Date(dueDate) : null,
        position: calculatedPosition,
        labels,
      });
      const savedTask = await queryRunner.manager.save(newTask);
      savedTaskId = savedTask.id;
      savedTaskColumnId = savedTask.columnId;

      await queryRunner.commitTransaction();
    } catch (error) {
      await queryRunner.rollbackTransaction();
      throw new InternalServerErrorException(
        'Không thể tạo công việc, vui lòng thử lại.',
      );
    } finally {
      await queryRunner.release();
    }

    // Lấy thông tin cột để tìm boardId thông qua relation của column
    const columnInfo = await this.columnRepository.findOne({
      where: { id: savedTaskColumnId },
    });

    if (columnInfo) {
      // 📝 GHI LOG: Tạo task mới
      await this.activityLogService.create(user.id, {
        boardId: columnInfo.boardId,
        action: 'CREATED_TASK',
        entityType: 'TASK',
        entityId: savedTaskId,
        details: { title: createTaskDto.title },
      });
    }

    return await this.taskRepository.findOne({
      where: { id: savedTaskId },
      relations: {
        column: true,
        labels: true,
        members: { user: true },
      },
    });
  }
  /**
   * 2. LẤY CHI TIẾT TASK
   */
  async findOne(id: string): Promise<Task> {
    const task = await this.taskRepository.findOne({
      where: { id },
      relations: {
        members: true,
        labels: true,
        column: true,
      },
    });

    if (!task) {
      throw new NotFoundException(`Không tìm thấy Task với ID: ${id}`);
    }

    return task;
  }
  async addMemberForTask(
    taskId: string,
    userIds: string[],

    currentUserId: string, // Thêm tham số này để fallback
    leaderId?: string,
  ) {
    // 1. Kiểm tra task có tồn tại không
    const task = await this.taskRepository.findOne({
      where: { id: taskId },
      relations: {
        members: {
          user: true,
        },
      },
    });

    if (!task) {
      throw new NotFoundException(`Task với ID ${taskId} không tồn tại.`);
    }

    const existingMembers = task.members || [];

    // --- LOGIC MỚI: NẾU DANH SÁCH GỬI LÊN RỖNG ---
    let finalUserIds = userIds || [];
    let finalLeaderId = leaderId;

    if (finalUserIds.length === 0) {
      // Nếu không chọn ai mà có thông tin người đang thao tác, tự động gán chính họ
      if (currentUserId) {
        finalUserIds = [currentUserId];
        finalLeaderId = currentUserId; // Đồng thời là leader luôn
      } else {
        // Trường hợp không có currentUserId (hi hữu), xóa sạch như cũ hoặc xử lý tùy ý
        if (existingMembers.length > 0) {
          await this.taskMemberRepository.remove(existingMembers);
        }
        return { message: 'Đã xóa toàn bộ thành viên khỏi task thành công' };
      }
    }
    // ---------------------------------------------

    // Xác định ai sẽ là Leader
    let targetLeaderId = finalLeaderId;
    if (!targetLeaderId || !finalUserIds.includes(targetLeaderId)) {
      targetLeaderId = finalUserIds[0];
    }

    // 3. Xóa các thành viên không còn nằm trong danh sách mới
    const membersToRemove = existingMembers.filter(
      (m) => !finalUserIds.includes(m.userId),
    );
    if (membersToRemove.length > 0) {
      await this.taskMemberRepository.remove(membersToRemove);
    }

    // 4. Cập nhật hoặc Thêm mới thành viên
    for (const userId of finalUserIds) {
      const role =
        userId === targetLeaderId
          ? TaskMemberRole.TASK_LEADER
          : TaskMemberRole.TASK_MEMBER;

      const existingMember = existingMembers.find((m) => m.userId === userId);
      if (existingMember) {
        if (existingMember.role !== role) {
          existingMember.role = role;
          await this.taskMemberRepository.save(existingMember);
        }
      } else {
        const newMember = this.taskMemberRepository.create({
          taskId,
          userId,
          role,
        });
        await this.taskMemberRepository.save(newMember);
      }
    }

    // Trả về thông tin task kèm danh sách member mới nhất
    return this.taskRepository.findOne({
      where: { id: taskId },
      relations: {
        members: {
          user: true,
        },
      },
    });
  }

  /**
   * 3. LẤY DANH SÁCH TASK THEO COLUMN ID
   */
  async findAllByColumn(columnId: string): Promise<Task[]> {
    return await this.taskRepository.find({
      where: { columnId },
      order: { position: 'ASC' },
      relations: {
        members: true,
        labels: true,
      },
      select: {
        id: true,
        columnId: true,
        title: true,
        description: true,
        position: true,
        priority: true,
        dueDate: true,
        isCompleted: true,
        members: {
          user: {
            id: true,
            name: true,
            image: true,
          },
        },
        labels: {
          id: true,
          title: true,
          color: true,
        },
      },
    });
  }

  /**
   * 4. CẬP NHẬT TASK
   */
  async update(
    id: string,
    updateTaskDto: UpdateTaskDto,
    user?: User,
  ): Promise<Task> {
    const task = await this.findOne(id);
    const wasCompleted = Boolean(task.isCompleted);

    // 1. Không cho phép hoàn tác từ completed (true) về chưa hoàn thành (false)
    if (wasCompleted && updateTaskDto.isCompleted === false) {
      throw new BadRequestException(
        'Công việc đã hoàn thành, không thể chuyển về trạng thái chưa hoàn thành!',
      );
    }

    // 2. Khi chuyển sang completed (true) -> kiểm tra thành viên & sub-task
    if (updateTaskDto.isCompleted === true && !wasCompleted) {
      // ✅ MỚI: Kiểm tra task phải có ít nhất 2 thành viên
      const taskMembers = await this.taskMemberRepository.find({
        where: { taskId: task.id },
        select: { id: true, userId: true },
      });

      if (taskMembers.length < 1) {
        throw new BadRequestException(
          `Không thể hoàn thành công việc. Yêu cầu phải có ít nhất 2 thành viên tham gia (hiện tại: ${taskMembers.length}).`,
        );
      }

      // Kiểm tra số lượng sub-task
      const subTasks =
        task.subTasks ??
        (await this.subTaskRepository.find({
          where: { taskId: task.id },
          select: {
            id: true,
            status: true,
            title: true,
          },
        }));

      if (subTasks.length < 2) {
        throw new BadRequestException(
          `Không thể hoàn thành công việc. Yêu cầu phải có ít nhất 2 công việc con (hiện tại: ${subTasks.length}).`,
        );
      }

      // Kiểm tra tất cả công việc con phải đạt PASSED
      const unpassedSubTasks = subTasks.filter(
        (subTask) => subTask.status !== SubTaskStatus.PASSED,
      );

      if (unpassedSubTasks.length > 0) {
        const pendingTitles = unpassedSubTasks.map((st) => st.title).join(', ');

        throw new BadRequestException(
          `Không thể hoàn thành công việc vì còn ${unpassedSubTasks.length} công việc con chưa đạt (PASSED): ${pendingTitles}`,
        );
      }
    }

    const { labelIds, dueDate, ...updateData } = updateTaskDto;

    if (labelIds !== undefined) {
      task.labels =
        labelIds.length > 0
          ? await this.labelRepository.findBy({ id: In(labelIds) })
          : [];
    }

    if (dueDate !== undefined) {
      task.dueDate = dueDate ? new Date(dueDate) : null;
    }

    Object.keys(updateData).forEach((key) => {
      if (updateData[key] !== undefined) {
        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        task[key] = updateData[key];
      }
    });

    const savedTask = await this.taskRepository.save(task);

    // 3. CỘNG XP KHI TASK VỪA CHUYỂN TỪ CHƯA HOÀN THÀNH (false) -> HOÀN THÀNH (true)
    if (!wasCompleted && savedTask.isCompleted === true) {
      await this.rewardXpForCompletedTask(savedTask);
    }

    // 📝 GHI LOG: Cập nhật task (nếu có user thực hiện)
    if (user && task.column) {
      await this.activityLogService.create(user.id, {
        boardId: task.column.boardId,
        action: 'UPDATED_TASK',
        entityType: 'TASK',
        entityId: task.id,
        details: { updatedFields: Object.keys(updateTaskDto) },
      });
    }

    return savedTask;
  }

  /**
   * Hàm phụ: Tính XP dựa trên mức độ ưu tiên (priority) và cộng cho từng thành viên trong task.
   * Thành viên có vai trò TASK_LEADER sẽ được cộng XP cao hơn thành viên thường.
   */
  private async rewardXpForCompletedTask(task: Task): Promise<void> {
    // 1. Quy đổi XP gốc theo mức độ ưu tiên (càng gấp càng cao)
    const priorityKey = String(task.priority ?? '').toUpperCase();
    let baseXp = 10; // Mặc định (LOW hoặc không set)

    switch (priorityKey) {
      case 'URGENT':
        baseXp = 30;
        break;
      case 'HIGH':
        baseXp = 20;
        break;
      case 'MEDIUM':
        baseXp = 15;
        break;
      case 'LOW':
      default:
        baseXp = 10;
        break;
    }

    // 2. Lấy danh sách thành viên được gán vào task (điều chỉnh tên relation cho khớp entity Task của bạn)
    // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access
    const taskMembers = (task as any).members ?? (task as any).assignees ?? [];

    if (!Array.isArray(taskMembers) || taskMembers.length === 0) {
      return;
    }

    // 3. Cộng XP cho từng thành viên (tránh cộng trùng nếu cùng 1 userId)
    const rewardedUserIds = new Set<string>();

    await Promise.all(
      taskMembers.map(async (member: any) => {
        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access
        const memberUserId = member.userId ?? member.user?.id ?? member.id;
        if (!memberUserId || rewardedUserIds.has(memberUserId)) return;
        rewardedUserIds.add(memberUserId);

        // Kiểm tra xem thành viên này có phải là TASK_LEADER không
        const role = String(member.role).toUpperCase();
        const isLeader = role === 'TASK_LEADER';

        // TASK_LEADER được cộng thêm 50% (làm tròn) so với thành viên thường
        const xpToAdd = isLeader ? Math.round(baseXp * 1.5) : baseXp;

        // Gọi AuthService.addUserXp mà bạn đã viết trước đó
        await this.authService.addUserXp(memberUserId, xpToAdd);
      }),
    );
  }

  /**
   * 5. KÉO THẢ / CHUYỂN CỘT (DRAG & DROP)
   */
  /**
   * 4. KÉO THẢ / CHUYỂN CỘT (DRAG & DROP)
   */
  async move(id: string, moveTaskDto: MoveTaskDto, user?: User): Promise<Task> {
    const { columnId, position } = moveTaskDto;

    // 1. Kiểm tra Task có tồn tại không
    const task = await this.taskRepository.findOne({ where: { id } });
    if (!task) {
      throw new NotFoundException(`Task với ID "${id}" không tồn tại.`);
    }

    // 2. Lấy thông tin cột cũ (để ghi log)
    const oldColumn = await this.columnRepository.findOne({
      where: { id: task.columnId },
    });

    // 3. Kiểm tra Column mới có tồn tại không
    const targetColumn = await this.columnRepository.findOne({
      where: { id: columnId },
    });
    if (!targetColumn) {
      throw new NotFoundException(`Column với ID "${columnId}" không tồn tại.`);
    }

    // 4. Cập nhật trực tiếp columnId và position (dạng float) — CHỈ 1 QUERY!
    await this.taskRepository.update(id, {
      columnId: columnId,
      position: position,
    });

    // 5. (Chỉ chạy khi cực kỳ hiếm) Kiểm tra nếu 2 task sát nhau quá mức (< 0.0001) mới đánh lại mốc
    const tasksInColumn = await this.taskRepository.find({
      where: { columnId },
      order: { position: 'ASC' },
    });

    let needRebalance = false;
    for (let i = 1; i < tasksInColumn.length; i++) {
      if (
        Math.abs(tasksInColumn[i].position - tasksInColumn[i - 1].position) <
        0.0001
      ) {
        needRebalance = true;
        break;
      }
    }

    if (needRebalance) {
      for (let i = 0; i < tasksInColumn.length; i++) {
        await this.taskRepository.update(tasksInColumn[i].id, {
          position: (i + 1) * 1000,
        });
      }
    }

    // 6. Ghi log lịch sử di chuyển
    if (user) {
      await this.activityLogService.create(user.id, {
        boardId: targetColumn.boardId,
        action: 'MOVED_TASK',
        entityType: 'TASK',
        entityId: task.id,
        details: {
          taskTitle: task.title,
          fromColumn: {
            id: oldColumn ? oldColumn.id : null,
            name: oldColumn ? oldColumn.title : 'Không xác định',
          },
          toColumn: {
            id: targetColumn.id,
            name: targetColumn.title,
          },
        },
      });
    }

    return await this.taskRepository.findOne({
      where: { id },
      relations: {
        members: true,
        labels: true,
        column: true,
      },
    });
  }

  /**
   * 6. XÓA MỀM (Soft Delete)
   */
  async remove(id: string, user?: User): Promise<{ message: string }> {
    const task = await this.findOne(id);
    await this.taskRepository.softDelete(task.id);

    // 📝 GHI LOG: Xóa task
    if (user && task.column) {
      await this.activityLogService.create(user.id, {
        boardId: task.column.boardId,
        action: 'DELETED_TASK',
        entityType: 'TASK',
        entityId: task.id,
        details: { taskTitle: task.title },
      });
    }

    return { message: 'Xóa Task thành công' };
  }

  /**
   * 7. KHÔI PHỤC TASK ĐÃ XÓA
   */
  async restore(id: string, user?: User): Promise<Task> {
    await this.taskRepository.restore(id);
    const task = await this.findOne(id);

    // 📝 GHI LOG: Khôi phục task
    if (user && task.column) {
      await this.activityLogService.create(user.id, {
        boardId: task.column.boardId,
        action: 'RESTORED_TASK',
        entityType: 'TASK',
        entityId: task.id,
        details: { taskTitle: task.title },
      });
    }

    return task;
  }
  async moveTask(taskId: string, targetColumnId: string, position: number) {
    await this.taskRepository.update(taskId, {
      columnId: targetColumnId,
      position,
    });
    return { success: true };
  }
}
