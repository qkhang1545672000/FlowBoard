/* eslint-disable @typescript-eslint/no-unsafe-argument */
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { SubTask, SubTaskSource } from './entities/sub-task.entity';
import { CreateSubTaskDto } from './dto/create-sub-task.dto';
import { UpdateSubTaskDto } from './dto/update-sub-task.dto';
import { Task } from 'src/app/task/entities/task.entity';

@Injectable()
export class SubTaskService {
  constructor(
    @InjectRepository(SubTask)
    private readonly subTaskRepository: Repository<SubTask>,
    @InjectRepository(Task)
    private readonly taskRepository: Repository<Task>,
  ) {}

  private async getTaskWithAccess(
    taskId: string,
    userId: string,
  ): Promise<Task> {
    const task = await this.taskRepository.findOne({
      where: {
        id: taskId,
        column: {
          board: {
            workspace: {
              members: {
                userId,
              },
            },
          },
        },
      },
      relations: {
        column: {
          board: true,
        },
      },
    });

    if (!task) {
      throw new NotFoundException(
        `Task với ID ${taskId} không tồn tại hoặc bạn không có quyền truy cập`,
      );
    }

    return task;
  }

  private formatDuration(diffMs: number): {
    days: number;
    hours: number;
    minutes: number;
  } {
    const totalMinutes = Math.max(0, Math.floor(diffMs / (1000 * 60)));
    const days = Math.floor(totalMinutes / (60 * 24));
    const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
    const minutes = totalMinutes % 60;
    return { days, hours, minutes };
  }

  private buildTimeMeta(
    subTask: SubTask,
    now: number,
  ): {
    timeLeft: string;
    isOverdue: boolean;
  } {
    if (subTask.startDate) {
      const startDiff = new Date(subTask.startDate).getTime() - now;
      if (startDiff > 0) {
        const { days, hours, minutes } = this.formatDuration(startDiff);
        if (days > 0) {
          return {
            timeLeft: `Còn ${days} ngày ${hours} giờ nữa bắt đầu`,
            isOverdue: false,
          };
        }
        if (hours > 0) {
          return {
            timeLeft: `Còn ${hours} giờ ${minutes} phút nữa bắt đầu`,
            isOverdue: false,
          };
        }
        return {
          timeLeft: `Còn ${minutes} phút nữa bắt đầu`,
          isOverdue: false,
        };
      }
    }

    if (subTask.dueDate) {
      const dueDiff = new Date(subTask.dueDate).getTime() - now;
      if (dueDiff <= 0) {
        return {
          timeLeft: 'Đã quá hạn',
          isOverdue: true,
        };
      }
      const { days, hours, minutes } = this.formatDuration(dueDiff);
      if (days > 0) {
        return {
          timeLeft: `Còn ${days} ngày ${hours} giờ`,
          isOverdue: false,
        };
      }
      if (hours > 0) {
        return {
          timeLeft: `Còn ${hours} giờ ${minutes} phút`,
          isOverdue: false,
        };
      }
      return {
        timeLeft: `Còn ${minutes} phút`,
        isOverdue: false,
      };
    }

    return {
      timeLeft: '',
      isOverdue: false,
    };
  }

  // Lấy danh sách subtask theo taskId
  async findAllByTask(taskId: string, userId: string) {
    await this.getTaskWithAccess(taskId, userId);

    const subTasks = await this.subTaskRepository.find({
      where: { taskId },
      relations: {
        assignee: true,
        assignedBy: true,
        updatedBy: true,
      },
      order: { position: 'ASC' },
    });

    const now = Date.now();

    return subTasks.map((subTask) => ({
      ...subTask,
      ...this.buildTimeMeta(subTask, now),
    }));
  }

  // Tạo subtask mới
  async create(dto: CreateSubTaskDto, currentUserId: string): Promise<SubTask> {
    await this.getTaskWithAccess(dto.taskId, currentUserId);

    const lastSubTask = await this.subTaskRepository.findOne({
      where: { taskId: dto.taskId },
      order: { position: 'DESC' },
    });

    const position = lastSubTask ? Number(lastSubTask.position) + 1000 : 1000;
    const source = dto.source ?? SubTaskSource.TASK_LEADER;
    const isRequired =
      source === SubTaskSource.BOARD_REQUIRED
        ? true
        : (dto.isRequired ?? false);

    if (
      dto.startDate &&
      dto.dueDate &&
      new Date(dto.dueDate) < new Date(dto.startDate)
    ) {
      throw new BadRequestException(
        'Hạn chót (dueDate) không được nhỏ hơn thời gian bắt đầu (startDate).',
      );
    }

    const subTask = this.subTaskRepository.create({
      taskId: dto.taskId,
      title: dto.title,
      completed: dto.completed ?? false,
      isRequired,
      source,
      position,
      assigneeId: dto.assigneeId ?? null,
      assignedById: dto.assigneeId ? currentUserId : null,
      assignedAt: dto.assigneeId ? new Date() : null,
      updatedById: currentUserId,
      startDate: dto.startDate ? new Date(dto.startDate) : null,
      dueDate: dto.dueDate ? new Date(dto.dueDate) : null,
    });

    return await this.subTaskRepository.save(subTask);
  }

  // Cập nhật subtask
  async update(
    id: string,
    dto: UpdateSubTaskDto & {
      assigneeId?: string | null;
      isRequired?: boolean;
      source?: SubTaskSource;
      position?: number;
    },
    currentUserId: string,
  ): Promise<SubTask> {
    const subTask = await this.subTaskRepository.findOne({ where: { id } });
    if (!subTask) {
      throw new NotFoundException(`SubTask với ID ${id} không tồn tại.`);
    }

    await this.getTaskWithAccess(subTask.taskId, currentUserId);

    if (dto.startDate !== undefined) {
      subTask.startDate = dto.startDate ? new Date(dto.startDate) : null;
    }
    if (dto.dueDate !== undefined) {
      subTask.dueDate = dto.dueDate ? new Date(dto.dueDate) : null;
    }
    if (dto.title !== undefined) {
      subTask.title = dto.title;
    }
    if (dto.completed !== undefined) {
      subTask.completed = dto.completed;
    }
    if (dto.position !== undefined) {
      subTask.position = dto.position;
    }
    if (dto.isRequired !== undefined) {
      subTask.isRequired = dto.isRequired;
    }
    if (dto.source !== undefined) {
      subTask.source = dto.source;
    }

    if (dto.assigneeId !== undefined) {
      const assigneeChanged = dto.assigneeId !== subTask.assigneeId;
      subTask.assigneeId = dto.assigneeId;
      if (assigneeChanged) {
        subTask.assignedById = dto.assigneeId ? currentUserId : null;
        subTask.assignedAt = dto.assigneeId ? new Date() : null;
      }
    }

    if (
      subTask.startDate &&
      subTask.dueDate &&
      subTask.dueDate < subTask.startDate
    ) {
      throw new BadRequestException(
        'Hạn chót (dueDate) không được nhỏ hơn thời gian bắt đầu (startDate).',
      );
    }

    subTask.updatedById = currentUserId;

    return await this.subTaskRepository.save(subTask);
  }

  // Xóa subtask
  async remove(
    id: string,
    currentUserId: string,
  ): Promise<{ message: string }> {
    const subTask = await this.subTaskRepository.findOne({ where: { id } });
    if (!subTask) {
      throw new NotFoundException(`SubTask với ID ${id} không tồn tại.`);
    }

    await this.getTaskWithAccess(subTask.taskId, currentUserId);

    if (subTask.source === SubTaskSource.BOARD_REQUIRED && subTask.isRequired) {
      throw new ForbiddenException(
        'Không thể xóa công việc con bắt buộc của Board',
      );
    }

    await this.subTaskRepository.remove(subTask);
    return { message: 'Xóa công việc con thành công' };
  }
}
