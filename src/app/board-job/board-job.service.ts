import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { BoardJob } from './entities/board-job.entity';
import { BoardJobFile } from './entities/board-job-file.entity';
import { Board } from '../board/entities/board.entity';
import { CreateBoardJobDto } from './dto/create-board-job.dto';
import { UpdateBoardJobDto } from './dto/update-board-job.dto';
import { ReviewBoardJobDto } from './dto/review-board-job.dto';
import { BoardService } from '../board/board.service';
import { WorkspaceService } from '../workspace/workspace.service';
import { CloudinaryService } from '../cloudinary/cloudinary.service'; // chỉnh lại path nếu khác

@Injectable()
export class BoardJobService {
  constructor(
    @InjectRepository(BoardJob)
    private readonly boardJobRepository: Repository<BoardJob>,
    @InjectRepository(BoardJobFile)
    private readonly boardJobFileRepository: Repository<BoardJobFile>,
    @InjectRepository(Board)
    private readonly boardRepository: Repository<Board>,
    private readonly boardService: BoardService,
    private readonly workspaceService: WorkspaceService,
    private readonly cloudinaryService: CloudinaryService,
  ) {}

  private validateDates(startDate?: Date | null, dueDate?: Date | null) {
    if (startDate && dueDate && dueDate.getTime() < startDate.getTime()) {
      throw new BadRequestException('dueDate không được nhỏ hơn startDate');
    }
  }

  /**
   * Workspace Owner / Workspace Leader hoặc Board Owner / Board Leader mới được giao / đánh giá BoardJob
   */
  private async ensureCanManageBoardJob(
    boardId: string,
    userId: string,
  ): Promise<Board> {
    const board = await this.boardRepository.findOne({
      where: { id: boardId },
    });
    if (!board) {
      throw new NotFoundException('Không tìm thấy Board');
    }

    const [isWsPrivileged, isBoardPrivileged] = await Promise.all([
      this.workspaceService.checkIsOwnOrLeaderWorkspace(
        board.workspaceId,
        userId,
      ),
      this.boardService.checkIsOwnOrLeader(boardId, userId),
    ]);
    console.log('isWsPrivilegedK', isWsPrivileged);
    console.log('isBoardPrivilegedK', isBoardPrivileged);
    if (!isWsPrivileged && !isBoardPrivileged) {
      throw new ForbiddenException(
        'Bạn không có quyền quản lý hoặc đánh giá hạng mục của Board này',
      );
    }

    return board;
  }

  // Thêm vào src/app/board/board-job.service.ts
  async findAllByWorkspace(workspaceId: string, currentUserId: string) {
    const isWsPrivileged =
      await this.workspaceService.checkIsOwnOrLeaderWorkspace(
        workspaceId,
        currentUserId,
      );

    if (!isWsPrivileged) {
      throw new ForbiddenException(
        'Bạn không có quyền xem tổng hợp công việc giao của Workspace này',
      );
    }

    const jobs = await this.boardJobRepository
      .createQueryBuilder('job')
      .innerJoinAndSelect('job.board', 'board')
      .leftJoinAndSelect('job.files', 'files')
      .where('board.workspaceId = :workspaceId', { workspaceId })
      .andWhere('board.deletedAt IS NULL')
      .orderBy('board.createdAt', 'ASC')
      .addOrderBy('job.createdAt', 'ASC')
      .getMany();

    return jobs.map((job) => ({
      id: job.id,
      boardId: job.boardId,
      boardTitle: job.board?.title,
      boardSlug: job.board?.slug,
      content: job.content,
      status: job.status,
      feedback: job.feedback,
      startDate: job.startDate,
      dueDate: job.dueDate,
      reviewedAt: job.reviewedAt,
      files: job.files ?? [],
    }));
  }

  async create(boardId: string, dto: CreateBoardJobDto, currentUserId: string) {
    await this.ensureCanManageBoardJob(boardId, currentUserId);

    const startDate = dto.startDate ? new Date(dto.startDate) : null;
    const dueDate = dto.dueDate ? new Date(dto.dueDate) : null;
    this.validateDates(startDate, dueDate);

    const job = this.boardJobRepository.create({
      boardId,
      content: dto.content,
      startDate,
      dueDate,
      assignedById: currentUserId,
    });

    return this.boardJobRepository.save(job);
  }

  async findAllByBoard(boardId: string, userId: string) {
    const isMember = await this.boardService.isCheckMemberBoard(
      boardId,
      userId,
    );
    if (!isMember) {
      throw new ForbiddenException(
        'Bạn không phải là thành viên của Board này',
      );
    }

    return this.boardJobRepository.find({
      where: { boardId },
      relations: { files: true },
      order: { createdAt: 'ASC' },
    });
  }

  async update(jobId: string, dto: UpdateBoardJobDto, currentUserId: string) {
    const job = await this.boardJobRepository.findOne({ where: { id: jobId } });
    if (!job) {
      throw new NotFoundException('Không tìm thấy BoardJob');
    }

    await this.ensureCanManageBoardJob(job.boardId, currentUserId);

    const nextStart =
      dto.startDate !== undefined
        ? dto.startDate
          ? new Date(dto.startDate)
          : null
        : job.startDate;
    const nextDue =
      dto.dueDate !== undefined
        ? dto.dueDate
          ? new Date(dto.dueDate)
          : null
        : job.dueDate;

    this.validateDates(nextStart, nextDue);

    if (dto.content !== undefined) job.content = dto.content;
    job.startDate = nextStart;
    job.dueDate = nextDue;

    return this.boardJobRepository.save(job);
  }

  async review(jobId: string, dto: ReviewBoardJobDto, currentUserId: string) {
    const job = await this.boardJobRepository.findOne({ where: { id: jobId } });
    if (!job) {
      throw new NotFoundException('Không tìm thấy BoardJob');
    }

    await this.ensureCanManageBoardJob(job.boardId, currentUserId);

    job.status = dto.status;
    job.feedback = dto.feedback ?? job.feedback;
    job.reviewedById = currentUserId;
    job.reviewedAt = new Date();

    return this.boardJobRepository.save(job);
  }

  async remove(jobId: string, currentUserId: string) {
    const job = await this.boardJobRepository.findOne({
      where: { id: jobId },
      relations: { files: true },
    });
    if (!job) {
      throw new NotFoundException('Không tìm thấy BoardJob');
    }

    await this.ensureCanManageBoardJob(job.boardId, currentUserId);

    // Xóa file trên Cloudinary trước khi xóa record DB
    for (const f of job.files || []) {
      const publicId = f.publicId || this.extractPublicIdFromUrl(f.fileUrl);
      if (publicId) {
        await this.cloudinaryService.deleteFile(publicId).catch(() => null);
      }
    }

    await this.boardJobRepository.remove(job);
    return { success: true, message: 'Đã xóa BoardJob thành công' };
  }

  // --- QUẢN LÝ BOARD_JOB_FILES ---

  async uploadFile(
    jobId: string,
    file: Express.Multer.File,
    currentUserId: string,
  ) {
    if (!file) {
      throw new BadRequestException('Vui lòng chọn file để tải lên');
    }

    const job = await this.boardJobRepository.findOne({ where: { id: jobId } });
    if (!job) {
      throw new NotFoundException('Không tìm thấy BoardJob');
    }

    const board = await this.boardRepository.findOne({
      where: { id: job.boardId },
    });
    const isMember = await this.boardService.isCheckMemberBoard(
      job.boardId,
      currentUserId,
    );
    if (!isMember) {
      throw new ForbiddenException(
        'Bạn không có quyền tải file lên BoardJob này',
      );
    }

    const uploaded = await this.cloudinaryService.uploadWithContext(file, {
      workspaceId: board?.workspaceId,
      boardId: job.boardId,
      boardJobId: job.id,
      scope: 'board-job-file',
    });

    const jobFile = this.boardJobFileRepository.create({
      boardJobId: job.id,
      fileName: file.originalname,
      publicId:
        uploaded.public_id ?? this.extractPublicIdFromUrl(uploaded.secure_url),
      fileUrl: uploaded.secure_url,
      fileSize: file.size,
      mimeType: file.mimetype,
      uploadedById: currentUserId,
    });

    return this.boardJobFileRepository.save(jobFile);
  }

  async replaceFile(
    fileId: string,
    file: Express.Multer.File,
    currentUserId: string,
  ) {
    if (!file) {
      throw new BadRequestException('Vui lòng chọn file mới để cập nhật');
    }

    const existingFile = await this.boardJobFileRepository.findOne({
      where: { id: fileId },
      relations: { boardJob: true },
    });
    if (!existingFile) {
      throw new NotFoundException('Không tìm thấy file');
    }

    const isMember = await this.boardService.isCheckMemberBoard(
      existingFile.boardJob.boardId,
      currentUserId,
    );
    if (!isMember) {
      throw new ForbiddenException('Bạn không có quyền cập nhật file này');
    }

    const board = await this.boardRepository.findOne({
      where: { id: existingFile.boardJob.boardId },
    });

    const oldPublicId =
      existingFile.publicId ||
      this.extractPublicIdFromUrl(existingFile.fileUrl);

    const uploaded = await this.cloudinaryService.uploadWithContext(file, {
      // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access
      workspaceId: board?.workspaceId,
      boardId: existingFile.boardJob.boardId,
      boardJobId: existingFile.boardJobId,
      scope: 'board-job-file',
      replacePublicId: oldPublicId,
    });

    existingFile.fileName = file.originalname;
    existingFile.publicId =
      uploaded.public_id ?? this.extractPublicIdFromUrl(uploaded.secure_url);
    existingFile.fileUrl = uploaded.secure_url;
    existingFile.fileSize = file.size;
    existingFile.mimeType = file.mimetype;
    existingFile.uploadedById = currentUserId;

    return this.boardJobFileRepository.save(existingFile);
  }

  async deleteFile(fileId: string, currentUserId: string) {
    const existingFile = await this.boardJobFileRepository.findOne({
      where: { id: fileId },
      relations: { boardJob: true },
    });
    if (!existingFile) {
      throw new NotFoundException('Không tìm thấy file');
    }

    // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
    const isMember = await this.boardService.isCheckMemberBoard(
      existingFile.boardJob.boardId,
      currentUserId,
    );
    if (!isMember) {
      throw new ForbiddenException('Bạn không có quyền xóa file này');
    }

    const publicId =
      existingFile.publicId ||
      this.extractPublicIdFromUrl(existingFile.fileUrl);
    if (publicId) {
      await this.cloudinaryService.deleteFile(publicId).catch(() => null);
    }

    await this.boardJobFileRepository.remove(existingFile);
    return { success: true, message: 'Đã xóa file thành công' };
  }

  /**
   * Fallback tách public_id từ secure_url của Cloudinary khi bản ghi cũ chưa có publicId
   */
  private extractPublicIdFromUrl(url: string): string | null {
    if (!url) return null;
    try {
      const match = url.match(/\/upload\/(?:v\d+\/)?(.+?)(?:\.[a-zA-Z0-9]+)?$/);
      return match ? decodeURIComponent(match[1]) : null;
    } catch {
      return null;
    }
  }
}
