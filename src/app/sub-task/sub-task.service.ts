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
import { AuthService } from '../auth/auth.service';
import { NotificationService } from '../notification/notification.service';
import {
  NotificationScope,
  NotificationType,
} from 'src/shared/types/notification.enum';
import { TaskMember } from '../task/entities/task-member.entity';
import { TaskMemberRole } from 'src/shared/types/TaskMemberRole.enum';

@Injectable()
export class SubTaskService {
  constructor(
    @InjectRepository(SubTask)
    private readonly subTaskRepository: Repository<SubTask>,
    @InjectRepository(SubTaskFile)
    private readonly subTaskFileRepository: Repository<SubTaskFile>,
    @InjectRepository(Task)
    private readonly taskRepository: Repository<Task>,
    @InjectRepository(TaskMember)
    private readonly taskMemberRepository: Repository<TaskMember>,
    private readonly notificationService: NotificationService,
    private readonly cloudinaryService: CloudinaryService,
    private readonly authService: AuthService,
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
        updatedAt: 'DESC',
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
  ): Promise<SubTask & { message?: string; xpDeducted?: number }> {
    const { subTask } = await this.getSubTaskWithAccess(id, currentUserId);
    const previousStatus = subTask.status;

    // 1. Kiểm tra quyền gửi yêu cầu đánh giá
    await this.validateReviewSubmissionPermission(
      subTask,
      previousStatus,
      dto.status,
      currentUserId,
    );

    // 2. Xử lý khóa khi FAILED >= 3 hoặc reset về PENDING
    this.handleFailedLockAndReset(subTask, previousStatus, dto.status);

    // 3. Áp dụng các thay đổi dữ liệu & validate thời gian
    this.applySubTaskUpdates(subTask, dto, currentUserId);
    this.validateSubTaskDates(subTask);

    // 4. Đếm số lần FAILED mới
    const isNewlyFailed =
      dto.status === SubTaskStatus.FAILED &&
      previousStatus !== SubTaskStatus.FAILED;
    if (isNewlyFailed) {
      subTask.failedCount = (subTask.failedCount ?? 0) + 1;
    }

    // 5. Lưu database
    subTask.updatedById = currentUserId;
    const savedSubTask = await this.subTaskRepository.save(subTask);

    // 6. Xử lý trừ XP & gửi thông báo nếu FAILED >= 3
    const penaltyResult = await this.handleFailedPenaltyAndNotify(
      savedSubTask,
      isNewlyFailed,
      currentUserId,
    );

    return penaltyResult
      ? Object.assign(savedSubTask, penaltyResult)
      : savedSubTask;
  }

  // --- CÁC HÀM PRIVATE HỖ TRỢ ---

  /** Chặn member_task không được giao việc gửi yêu cầu REVIEW_REQUESTED */
  private async validateReviewSubmissionPermission(
    subTask: SubTask,
    previousStatus: SubTaskStatus,
    nextStatus: SubTaskStatus | undefined,
    currentUserId: string,
  ): Promise<void> {
    const isSubmittingReview =
      nextStatus === SubTaskStatus.REVIEW_REQUESTED &&
      previousStatus !== SubTaskStatus.REVIEW_REQUESTED;

    if (!isSubmittingReview) return;

    const taskMember = await this.taskMemberRepository.findOne({
      where: { taskId: subTask.taskId, userId: currentUserId },
    });

    const isOnlyTaskMember = taskMember?.role === TaskMemberRole.TASK_MEMBER;
    const isNotAssignee = subTask.assigneeId !== currentUserId;

    if (isOnlyTaskMember && isNotAssignee) {
      throw new ForbiddenException(
        'Bạn không phải người được giao công việc con này nên không thể gửi yêu cầu đánh giá!',
      );
    }
  }

  /** Chặn gửi lại khi FAILED >= 3 lần; cho phép reset về PENDING */
  private handleFailedLockAndReset(
    subTask: SubTask,
    previousStatus: SubTaskStatus,
    nextStatus: SubTaskStatus | undefined,
  ): void {
    const isFailedAtLeastThreeTimes = (subTask.failedCount ?? 0) >= 3;
    if (previousStatus !== SubTaskStatus.FAILED || !isFailedAtLeastThreeTimes) {
      return;
    }

    if (nextStatus === SubTaskStatus.PENDING) {
      subTask.failedCount = 0;
      return;
    }

    if (nextStatus !== undefined && nextStatus !== SubTaskStatus.FAILED) {
      throw new BadRequestException(
        `Công việc con này đã bị đánh giá FAILED ${subTask.failedCount} lần (vượt giới hạn). Vui lòng reset về PENDING để làm lại!`,
      );
    }
  }

  /** Gán các trường cơ bản, feedback/review và assigneeId vào entity */
  private applySubTaskUpdates(
    subTask: SubTask,
    dto: UpdateSubTaskDto & {
      assigneeId?: string | null;
      source?: SubTaskSource;
      position?: number;
      feedback?: string | null;
    },
    currentUserId: string,
  ): void {
    if (dto.startDate !== undefined) {
      subTask.startDate = dto.startDate ? new Date(dto.startDate) : null;
    }
    if (dto.dueDate !== undefined) {
      subTask.dueDate = dto.dueDate ? new Date(dto.dueDate) : null;
    }
    if (dto.title !== undefined) subTask.title = dto.title;
    if (dto.status !== undefined) subTask.status = dto.status;
    if (dto.source !== undefined) subTask.source = dto.source;

    // Feedback & người đánh giá
    if (dto.feedback !== undefined) {
      const normalizedFeedback = dto.feedback?.trim() || null;
      if (normalizedFeedback !== subTask.feedback) {
        subTask.feedback = normalizedFeedback;
        subTask.reviewedById = normalizedFeedback ? currentUserId : null;
        subTask.reviewedAt = normalizedFeedback ? new Date() : null;
      }
    } else if (
      dto.status === SubTaskStatus.PASSED ||
      dto.status === SubTaskStatus.FAILED
    ) {
      subTask.reviewedById = currentUserId;
      subTask.reviewedAt = new Date();
    }

    // Người được giao & lưu vết người giao
    if (dto.assigneeId !== undefined && dto.assigneeId !== subTask.assigneeId) {
      subTask.assigneeId = dto.assigneeId;
      subTask.assignedById = dto.assigneeId ? currentUserId : null;
      subTask.assignedAt = dto.assigneeId ? new Date() : null;
    }
  }

  /** Đảm bảo dueDate >= startDate */
  private validateSubTaskDates(subTask: SubTask): void {
    if (
      subTask.startDate &&
      subTask.dueDate &&
      subTask.dueDate < subTask.startDate
    ) {
      throw new BadRequestException(
        'Hạn chót (dueDate) không được nhỏ hơn thời gian bắt đầu (startDate).',
      );
    }
  }

  /** Trừ 5 XP và gửi thông báo DIRECT khi vừa đạt mốc FAILED >= 3 */
  private async handleFailedPenaltyAndNotify(
    savedSubTask: SubTask,
    isNewlyFailed: boolean,
    currentUserId: string,
  ): Promise<{ xpDeducted: number; message: string } | null> {
    const isSelfAssignedAndReviewed =
      Boolean(savedSubTask.assigneeId) &&
      savedSubTask.assigneeId === currentUserId &&
      savedSubTask.assignedById === currentUserId;

    if (
      !isNewlyFailed ||
      (savedSubTask.failedCount ?? 0) < 3 ||
      !savedSubTask.assigneeId ||
      isSelfAssignedAndReviewed
    ) {
      return null;
    }

    await this.authService.addUserXp(savedSubTask.assigneeId, -5);

    const message = `Công việc con "${savedSubTask.title}" đã bị đánh giá FAILED ${savedSubTask.failedCount} lần. Đã trừ 5 XP của người thực hiện và khóa gửi yêu cầu đánh giá lại!`;

    await this.notificationService.createNotificationForScope({
      senderId: currentUserId,
      type: NotificationType.SYSTEM,
      scope: NotificationScope.DIRECT,
      specificUserId: savedSubTask.assigneeId,
      taskId: savedSubTask.taskId,
      metadata: {
        customTitle: `Bạn bị trừ -5 XP do công việc con "${savedSubTask.title}" bị đánh giá FAILED ${savedSubTask.failedCount} lần!`,
        xpDeducted: -5,
        subTaskId: savedSubTask.id,
        failedCount: savedSubTask.failedCount,
      },
    });

    return { xpDeducted: -5, message };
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
