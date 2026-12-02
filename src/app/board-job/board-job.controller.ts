import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiConsumes,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { SessionAuthGuard } from 'src/core/guards/session-auth.guard';
import { CurrentUser } from 'src/shared/decorators/current-user.decorator';
import { User } from '../user/entities/user.entity';
import { BoardJobService } from './board-job.service';
import { CreateBoardJobDto } from './dto/create-board-job.dto';
import { UpdateBoardJobDto } from './dto/update-board-job.dto';
import { ReviewBoardJobDto } from './dto/review-board-job.dto';

@UseGuards(SessionAuthGuard)
@ApiTags('Board Jobs')
@ApiBearerAuth()
@Controller()
export class BoardJobController {
  constructor(private readonly boardJobService: BoardJobService) {}

  @Post('boards/:boardId/jobs')
  @ApiOperation({ summary: 'Tạo hạng mục kiểm tra / công việc cho Board' })
  create(
    @Param('boardId', ParseUUIDPipe) boardId: string,
    @Body() dto: CreateBoardJobDto,
    @CurrentUser() user: User,
  ) {
    return this.boardJobService.create(boardId, dto, user.id);
  }
  @Get('workspaces/:workspaceId/jobs')
  @ApiOperation({
    summary:
      'Lấy toàn bộ BoardJob kèm file và thông tin Board theo Workspace ID',
  })
  findAllByWorkspace(
    @Param('workspaceId', ParseUUIDPipe) workspaceId: string,
    @CurrentUser() user: User,
  ) {
    return this.boardJobService.findAllByWorkspace(workspaceId, user.id);
  }
  @Get('boards/:boardId/jobs')
  @ApiOperation({ summary: 'Lấy danh sách BoardJob kèm file theo Board ID' })
  findAllByBoard(
    @Param('boardId', ParseUUIDPipe) boardId: string,
    @CurrentUser() user: User,
  ) {
    return this.boardJobService.findAllByBoard(boardId, user.id);
  }

  @Patch('board-jobs/:jobId')
  @ApiOperation({ summary: 'Cập nhật thông tin / thời gian BoardJob' })
  update(
    @Param('jobId', ParseUUIDPipe) jobId: string,
    @Body() dto: UpdateBoardJobDto,
    @CurrentUser() user: User,
  ) {
    return this.boardJobService.update(jobId, dto, user.id);
  }

  @Patch('board-jobs/:jobId/review')
  @ApiOperation({ summary: 'Đánh giá Đạt / Chưa đạt cho BoardJob' })
  review(
    @Param('jobId', ParseUUIDPipe) jobId: string,
    @Body() dto: ReviewBoardJobDto,
    @CurrentUser() user: User,
  ) {
    return this.boardJobService.review(jobId, dto, user.id);
  }

  @Delete('board-jobs/:jobId')
  @ApiOperation({ summary: 'Xóa BoardJob và các file liên quan' })
  remove(
    @Param('jobId', ParseUUIDPipe) jobId: string,
    @CurrentUser() user: User,
  ) {
    return this.boardJobService.remove(jobId, user.id);
  }

  @Post('board-jobs/:jobId/files')
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Tải file minh chứng lên BoardJob' })
  @UseInterceptors(FileInterceptor('file'))
  uploadFile(
    @Param('jobId', ParseUUIDPipe) jobId: string,
    @UploadedFile() file: Express.Multer.File,
    @CurrentUser() user: User,
  ) {
    return this.boardJobService.uploadFile(jobId, file, user.id);
  }

  @Patch('board-job-files/:fileId')
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Thay thế file cũ bằng file mới trên Cloudinary' })
  @UseInterceptors(FileInterceptor('file'))
  replaceFile(
    @Param('fileId', ParseUUIDPipe) fileId: string,
    @UploadedFile() file: Express.Multer.File,
    @CurrentUser() user: User,
  ) {
    return this.boardJobService.replaceFile(fileId, file, user.id);
  }

  @Delete('board-job-files/:fileId')
  @ApiOperation({ summary: 'Xóa một file của BoardJob' })
  deleteFile(
    @Param('fileId', ParseUUIDPipe) fileId: string,
    @CurrentUser() user: User,
  ) {
    return this.boardJobService.deleteFile(fileId, user.id);
  }
}
