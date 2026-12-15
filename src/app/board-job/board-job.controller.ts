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
import { RequireBoardOwnerOrLeader } from 'src/shared/decorators/require-board-owner-or-leader.decorator';
import { RequireWorkspaceOwnerOrLeader } from 'src/shared/decorators/require-workspace-owner-or-leader.decorator';

@UseGuards(SessionAuthGuard)
@ApiTags('Board Jobs')
@ApiBearerAuth()
@Controller('board-jobs')
export class BoardJobController {
  constructor(private readonly boardJobService: BoardJobService) {}

  @Post(':boardId/jobs')
  @ApiOperation({ summary: 'Tạo hạng mục kiểm tra / công việc cho Board' })
  create(
    @Param('boardId', ParseUUIDPipe) boardId: string,
    @Body() dto: CreateBoardJobDto,
    @CurrentUser() user: User,
  ) {
    return this.boardJobService.create(boardId, dto, user.id);
  }
  @Get('w/:workspaceId/jobs')
  @UseGuards(SessionAuthGuard)
  @RequireWorkspaceOwnerOrLeader({ from: 'params', field: 'workspaceId' })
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
  @Get('file/:boardId/jobs')
  @RequireBoardOwnerOrLeader({ from: 'params', field: 'boardId' })
  @ApiOperation({ summary: 'Lấy danh sách BoardJob kèm file theo Board ID' })
  findAllByBoard(
    @Param('boardId', ParseUUIDPipe) boardId: string,
    @CurrentUser() user: User,
  ) {
    return this.boardJobService.findAllByBoard(boardId, user.id);
  }

  @Patch(':jobId')
  @ApiOperation({ summary: 'Cập nhật thông tin / thời gian BoardJob' })
  update(
    @Param('jobId', ParseUUIDPipe) jobId: string,
    @Body() dto: UpdateBoardJobDto,
    @CurrentUser() user: User,
  ) {
    return this.boardJobService.update(jobId, dto, user.id);
  }

  @Patch(':jobId/review')
  @ApiOperation({ summary: 'Đánh giá Đạt / Chưa đạt cho BoardJob' })
  review(
    @Param('jobId', ParseUUIDPipe) jobId: string,
    @Body() dto: ReviewBoardJobDto,
    @CurrentUser() user: User,
  ) {
    return this.boardJobService.review(jobId, dto, user.id);
  }

  @Delete(':jobId')
  @ApiOperation({ summary: 'Xóa BoardJob và các file liên quan' })
  remove(
    @Param('jobId', ParseUUIDPipe) jobId: string,
    @CurrentUser() user: User,
  ) {
    return this.boardJobService.remove(jobId, user.id);
  }

  @Post(':jobId/files')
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

  @Patch('files/:fileId')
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

  @Delete('files/:fileId')
  @ApiOperation({ summary: 'Xóa một file của BoardJob' })
  deleteFile(
    @Param('fileId', ParseUUIDPipe) fileId: string,
    @CurrentUser() user: User,
  ) {
    return this.boardJobService.deleteFile(fileId, user.id);
  }
}
