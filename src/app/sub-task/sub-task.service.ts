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
import { SubTaskFile } from './entities/sub-task-file.entity';
import { CreateSubTaskDto } from './dto/create-sub-task.dto';
import { UpdateSubTaskDto } from './dto/update-sub-task.dto';
import { Task } from 'src/app/task/entities/task.entity';
import { CloudinaryService } from '../cloudinary/cloudinary.service';
import { SubTaskStatus } from 'src/shared/types/sub-task-status.enum';

@Injectable()
export class SubTaskService {
  constructor(
    @InjectRepository(SubTask)
    private readonly subTaskRepository: Repository<SubTask>,
    @InjectRepository(SubTaskFile)
    private readonly subTaskFileRepository: Repository<SubTaskFile>,
    @InjectRepository(Task)
    private readonly taskRepository: Repository<Task>,
    private readonly cloudinaryService: CloudinaryService,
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

  private async getSubTaskWithAccess(
    subTaskId: string,
    userId: string,
  ): Promise<{ subTask: SubTask; task: Task }> {
    const subTask = await this.subTaskRepository.findOne({
      where: { id: subTaskId },
      relations: {
        files: true,
      },
    });

    if (!subTask) {
      throw new NotFoundException(`SubTask với ID ${subTaskId} không tồn tại.`);
    }

    const task = await this.getTaskWithAccess(subTask.taskId, userId);
    return { subTask, task };
  }

  private detectResourceType(
    mimeType?: string | null,
  ): 'image' | 'raw' | 'video' | 'auto' {
    if (!mimeType) return 'auto';
    if (mimeType.startsWith('image/')) return 'image';
    if (mimeType.startsWith('video/')) return 'video';
    return 'raw';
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
        reviewedBy: true,
        files: {
          uploadedBy: true,
        },
      },
      order: {
        position: 'ASC',
        files: {
          createdAt: 'ASC',
        },
      },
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

    if (
      dto.startDate &&
      dto.dueDate &&
      new Date(dto.dueDate) < new Date(dto.startDate)
    ) {
      throw new BadRequestException(
        'Hạn chót (dueDate) không được nhỏ hơn thời gian bắt đầu (startDate).',
      );
    }

    const feedback =
      (
        dto as CreateSubTaskDto & { feedback?: string | null }
      ).feedback?.trim() || null;

    const subTask = this.subTaskRepository.create({
      taskId: dto.taskId,
      title: dto.title,
      status: dto.status ?? SubTaskStatus.PENDING,
      source,
      position,
      assigneeId: dto.assigneeId ?? null,
      assignedById: dto.assigneeId ? currentUserId : null,
      assignedAt: dto.assigneeId ? new Date() : null,
      updatedById: currentUserId,
      feedback,
      reviewedById: feedback ? currentUserId : null,
      reviewedAt: feedback ? new Date() : null,
      startDate: dto.startDate ? new Date(dto.startDate) : null,
      dueDate: dto.dueDate ? new Date(dto.dueDate) : null,
    });

    return await this.subTaskRepository.save(subTask);
  }

  // Cập nhật subtask & lời nhận xét
  async update(
    id: string,
    dto: UpdateSubTaskDto & {
      assigneeId?: string | null;
      source?: SubTaskSource;
      position?: number;
      feedback?: string | null;
    },
    currentUserId: string,
  ): Promise<SubTask> {
    const { subTask } = await this.getSubTaskWithAccess(id, currentUserId);

    if (dto.startDate !== undefined) {
      subTask.startDate = dto.startDate ? new Date(dto.startDate) : null;
    }
    if (dto.dueDate !== undefined) {
      subTask.dueDate = dto.dueDate ? new Date(dto.dueDate) : null;
    }
    if (dto.title !== undefined) {
      subTask.title = dto.title;
    }
    if (dto.status !== undefined) {
      subTask.status = dto.status;
    }
    if (dto.position !== undefined) {
      subTask.position = dto.position;
    }
    if (dto.source !== undefined) {
      subTask.source = dto.source;
    }

    if (dto.feedback !== undefined) {
      const normalizedFeedback = dto.feedback?.trim() || null;
      const feedbackChanged = normalizedFeedback !== subTask.feedback;
      subTask.feedback = normalizedFeedback;
      if (feedbackChanged) {
        subTask.reviewedById = normalizedFeedback ? currentUserId : null;
        subTask.reviewedAt = normalizedFeedback ? new Date() : null;
      }
    } else if (
      dto.status !== undefined &&
      (dto.status === SubTaskStatus.PASSED ||
        dto.status === SubTaskStatus.FAILED)
    ) {
      subTask.reviewedById = currentUserId;
      subTask.reviewedAt = new Date();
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

  // Xóa subtask và dọn các file liên quan trên Cloudinary
  async remove(
    id: string,
    currentUserId: string,
  ): Promise<{ message: string }> {
    const { subTask } = await this.getSubTaskWithAccess(id, currentUserId);

    if (subTask.source === SubTaskSource.BOARD_REQUIRED) {
      throw new ForbiddenException(
        'Không thể xóa công việc con bắt buộc của Board',
      );
    }

    const files = subTask.files ?? [];
    for (const file of files) {
      if (file.publicId) {
        await this.cloudinaryService.deleteFile(
          file.publicId,
          this.detectResourceType(file.mimeType),
        );
      }
    }

    await this.subTaskRepository.remove(subTask);
    return { message: 'Xóa công việc con thành công' };
  }

  // Lấy danh sách file của một SubTask
  async getFiles(
    subTaskId: string,
    currentUserId: string,
  ): Promise<SubTaskFile[]> {
    await this.getSubTaskWithAccess(subTaskId, currentUserId);

    return this.subTaskFileRepository.find({
      where: { subTaskId },
      relations: {
        uploadedBy: true,
      },
      order: { createdAt: 'ASC' },
    });
  }

  // Tải file minh chứng lên SubTask
  async uploadFile(
    subTaskId: string,
    file: Express.Multer.File,
    currentUserId: string,
  ): Promise<SubTaskFile> {
    if (!file) {
      throw new BadRequestException('Vui lòng chọn file cần tải lên.');
    }

    const { subTask, task } = await this.getSubTaskWithAccess(
      subTaskId,
      currentUserId,
    );

    const uploaded = await this.cloudinaryService.uploadWithContext(
      file,
      {
        workspaceId: task.column?.board?.workspaceId,
        boardId: task.column?.boardId,
        taskId: subTask.taskId,
        subTaskId: subTask.id,
        scope: 'sub-task-file',
      },
      this.detectResourceType(file.mimetype),
    );

    const fileRecord = this.subTaskFileRepository.create({
      subTaskId: subTask.id,
      fileName: file.originalname,
      fileUrl: uploaded.secure_url,
      publicId: uploaded.public_id,
      fileSize: file.size ?? null,
      mimeType: file.mimetype ?? null,
      uploadedById: currentUserId,
    });

    return await this.subTaskFileRepository.save(fileRecord);
  }

  // Thay thế file cũ bằng file mới
  async replaceFile(
    fileId: string,
    file: Express.Multer.File,
    currentUserId: string,
  ): Promise<SubTaskFile> {
    if (!file) {
      throw new BadRequestException('Vui lòng chọn file mới để thay thế.');
    }

    const existingFile = await this.subTaskFileRepository.findOne({
      where: { id: fileId },
    });

    if (!existingFile) {
      throw new NotFoundException(`File với ID ${fileId} không tồn tại.`);
    }

    const { subTask, task } = await this.getSubTaskWithAccess(
      existingFile.subTaskId,
      currentUserId,
    );

    const uploaded = await this.cloudinaryService.uploadWithContext(
      file,
      {
        workspaceId: task.column?.board?.workspaceId,
        boardId: task.column?.boardId,
        taskId: subTask.taskId,
        subTaskId: subTask.id,
        scope: 'sub-task-file',
        replacePublicId: existingFile.publicId,
        replaceResourceType: this.detectResourceType(existingFile.mimeType),
      },
      this.detectResourceType(file.mimetype),
    );

    existingFile.fileName = file.originalname;
    existingFile.fileUrl = uploaded.secure_url;
    existingFile.publicId = uploaded.public_id;
    existingFile.fileSize = file.size ?? null;
    existingFile.mimeType = file.mimetype ?? null;
    existingFile.uploadedById = currentUserId;

    return await this.subTaskFileRepository.save(existingFile);
  }

  // Xóa một file của SubTask
  async deleteFile(
    fileId: string,
    currentUserId: string,
  ): Promise<{ success: boolean; message: string }> {
    const existingFile = await this.subTaskFileRepository.findOne({
      where: { id: fileId },
    });

    if (!existingFile) {
      throw new NotFoundException(`File với ID ${fileId} không tồn tại.`);
    }

    await this.getSubTaskWithAccess(existingFile.subTaskId, currentUserId);

    if (existingFile.publicId) {
      await this.cloudinaryService.deleteFile(
        existingFile.publicId,
        this.detectResourceType(existingFile.mimeType),
      );
    }

    await this.subTaskFileRepository.remove(existingFile);
    return { success: true, message: 'Đã xóa file minh chứng thành công' };
  }
}
