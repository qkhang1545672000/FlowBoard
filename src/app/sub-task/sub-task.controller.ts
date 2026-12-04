import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Query,
  UseGuards,
  ParseUUIDPipe,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiTags,
  ApiOperation,
  ApiBearerAuth,
  ApiQuery,
  ApiConsumes,
  ApiBody,
} from '@nestjs/swagger';

import { SubTaskService } from './sub-task.service';
import { CreateSubTaskDto } from './dto/create-sub-task.dto';
import { UpdateSubTaskDto } from './dto/update-sub-task.dto';
import { CurrentUser } from 'src/shared/decorators/current-user.decorator';
import { SessionAuthGuard } from 'src/core/guards/session-auth.guard';
import { User } from 'src/app/user/entities/user.entity';
import { ReviewSubTaskDto } from './dto/reviewSubTask.dto';

@UseGuards(SessionAuthGuard)
@ApiTags('SubTasks')
@ApiBearerAuth()
@Controller()
export class SubTaskController {
  constructor(private readonly subTaskService: SubTaskService) {}

  @Get('sub-tasks')
  @ApiOperation({ summary: 'Lấy danh sách công việc con theo Task ID' })
  @ApiQuery({ name: 'taskId', required: true, type: String })
  findAllByTask(
    @Query('taskId', ParseUUIDPipe) taskId: string,
    @CurrentUser() user: User,
  ) {
    return this.subTaskService.findAllByTask(taskId, user.id);
  }

  @Post('sub-tasks')
  @ApiOperation({ summary: 'Tạo mới một công việc con' })
  create(@Body() dto: CreateSubTaskDto, @CurrentUser() user: User) {
    return this.subTaskService.create(dto, user.id);
  }

  @Patch('sub-tasks/:id')
  @ApiOperation({
    summary:
      'Cập nhật công việc con (thời gian, trạng thái, tên, người làm, nhận xét)',
  })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateSubTaskDto,
    @CurrentUser() user: User,
  ) {
    return this.subTaskService.update(id, dto, user.id);
  }

  @Patch('sub-tasks/:id/review')
  @ApiOperation({
    summary: 'Đánh giá và ghi lời nhận xét cho công việc con',
  })
  review(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReviewSubTaskDto,
    @CurrentUser() user: User,
  ) {
    return this.subTaskService.update(id, dto, user.id);
  }

  @Delete('sub-tasks/:id')
  @ApiOperation({ summary: 'Xóa một công việc con' })
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: User) {
    return this.subTaskService.remove(id, user.id);
  }

  @Get('sub-tasks/:subTaskId/files')
  @ApiOperation({ summary: 'Lấy danh sách file minh chứng của SubTask' })
  getFiles(
    @Param('subTaskId', ParseUUIDPipe) subTaskId: string,
    @CurrentUser() user: User,
  ) {
    return this.subTaskService.getFiles(subTaskId, user.id);
  }

  @Post('sub-tasks/:subTaskId/files')
  @UseInterceptors(FileInterceptor('file'))
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        file: { type: 'string', format: 'binary' },
      },
    },
  })
  @ApiOperation({ summary: 'Tải file minh chứng lên SubTask' })
  uploadFile(
    @Param('subTaskId', ParseUUIDPipe) subTaskId: string,
    @UploadedFile() file: Express.Multer.File,
    @CurrentUser() user: User,
  ) {
    return this.subTaskService.uploadFile(subTaskId, file, user.id);
  }

  @Patch('sub-task-files/:fileId')
  @UseInterceptors(FileInterceptor('file'))
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        file: { type: 'string', format: 'binary' },
      },
    },
  })
  @ApiOperation({ summary: 'Thay thế file minh chứng của SubTask' })
  replaceFile(
    @Param('fileId', ParseUUIDPipe) fileId: string,
    @UploadedFile() file: Express.Multer.File,
    @CurrentUser() user: User,
  ) {
    return this.subTaskService.replaceFile(fileId, file, user.id);
  }

  @Delete('sub-task-files/:fileId')
  @ApiOperation({ summary: 'Xóa một file minh chứng của SubTask' })
  deleteFile(
    @Param('fileId', ParseUUIDPipe) fileId: string,
    @CurrentUser() user: User,
  ) {
    return this.subTaskService.deleteFile(fileId, user.id);
  }
}
