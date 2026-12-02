import { Injectable, Logger } from '@nestjs/common';
import {
  v2 as cloudinary,
  UploadApiErrorResponse,
  UploadApiOptions,
  UploadApiResponse,
} from 'cloudinary';
import * as streamifier from 'streamifier';

export interface UploadContext {
  workspaceId?: string;
  boardId?: string;
  taskId?: string;
  subTaskId?: string;
  boardJobId?: string;
  scope?: 'sub-task-file' | 'board-job-file' | 'avatar' | 'general';
  /** Tùy chọn ghi đè public_id cố định (nếu muốn) */
  publicId?: string;
  /** Nếu truyền file cũ cần xóa sau khi upload mới thành công */
  replacePublicId?: string | null;
  replaceResourceType?: 'image' | 'raw' | 'video' | 'auto';
}

@Injectable()
export class CloudinaryService {
  private readonly logger = new Logger(CloudinaryService.name);

  private buildFolder(ctx?: UploadContext): string {
    const parts: string[] = ['flowboard_uploads'];

    if (ctx?.workspaceId) parts.push(`ws_${ctx.workspaceId}`);
    if (ctx?.boardId) parts.push(`board_${ctx.boardId}`);
    if (ctx?.taskId) parts.push(`task_${ctx.taskId}`);
    if (ctx?.subTaskId) parts.push(`subtask_${ctx.subTaskId}`);
    if (ctx?.boardJobId) parts.push(`board_job_${ctx.boardJobId}`);
    if (!ctx?.workspaceId && !ctx?.boardId && ctx?.scope) {
      parts.push(ctx.scope);
    }

    return parts.join('/');
  }

  private streamUpload(
    file: Express.Multer.File,
    options: UploadApiOptions,
  ): Promise<UploadApiResponse> {
    return new Promise((resolve, reject) => {
      const upload = cloudinary.uploader.upload_stream(
        options,
        (error: UploadApiErrorResponse | undefined, result) => {
          if (error) {
            return reject(
              new Error(error.message || 'Cloudinary upload failed'),
            );
          }
          if (!result) {
            return reject(new Error('Cloudinary upload returned empty result'));
          }
          resolve(result);
        },
      );

      streamifier.createReadStream(file.buffer).pipe(upload);
    });
  }

  /**
   * Giữ nguyên hàm cũ để không làm lỗi các chỗ đã dùng trước đó
   */
  uploadImage(file: Express.Multer.File): Promise<UploadApiResponse> {
    return this.streamUpload(file, {
      folder: 'flowboard_uploads',
      resource_type: 'image',
    });
  }

  /**
   * Giữ nguyên hàm cũ để không làm lỗi các chỗ đã dùng trước đó
   */
  uploadFile(file: Express.Multer.File): Promise<UploadApiResponse> {
    return this.streamUpload(file, {
      folder: 'flowboard_uploads',
      resource_type: 'auto',
    });
  }

  /**
   * Upload có gắn ngữ cảnh (workspace / board / task / subTask / boardJob)
   * và hỗ trợ xóa file cũ nếu đang cập nhật thay thế
   */
  async uploadWithContext(
    file: Express.Multer.File,
    ctx: UploadContext = {},
    resourceType: 'image' | 'raw' | 'video' | 'auto' = 'auto',
  ): Promise<UploadApiResponse> {
    const folder = this.buildFolder(ctx);
    const options: UploadApiOptions = {
      folder,
      resource_type: resourceType,
    };

    if (ctx.publicId) {
      options.public_id = ctx.publicId;
      options.overwrite = true;
      options.invalidate = true;
      options.unique_filename = false;
    } else {
      options.use_filename = true;
      options.unique_filename = true;
    }

    // 1. Upload file mới trước để đảm bảo an toàn dữ liệu
    const result = await this.streamUpload(file, options);

    // 2. Xóa file cũ sau khi upload thành công (tránh xóa nhầm nếu trùng public_id vừa ghi đè)
    if (ctx.replacePublicId && ctx.replacePublicId !== result.public_id) {
      try {
        await this.deleteFile(
          ctx.replacePublicId,
          ctx.replaceResourceType ?? resourceType,
        );
      } catch (err) {
        this.logger.warn(
          `Không thể xóa file cũ trên Cloudinary (${ctx.replacePublicId}): ${(err as Error).message}`,
        );
      }
    }

    return result;
  }

  /**
   * Xóa file trên Cloudinary theo publicId
   */
  async deleteFile(
    publicId: string,
    resourceType: 'image' | 'raw' | 'video' | 'auto' = 'auto',
  ): Promise<void> {
    if (!publicId) return;

    if (resourceType === 'auto') {
      for (const type of ['image', 'raw', 'video'] as const) {
        const res = (await cloudinary.uploader.destroy(publicId, {
          resource_type: type,
          invalidate: true,
        })) as { result?: string };

        if (res?.result === 'ok') return;
      }
      return;
    }

    await cloudinary.uploader.destroy(publicId, {
      resource_type: resourceType,
      invalidate: true,
    });
  }
}
