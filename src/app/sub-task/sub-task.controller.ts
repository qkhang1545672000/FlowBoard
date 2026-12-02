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
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiBearerAuth,
  ApiQuery,
} from '@nestjs/swagger';
import { SubTaskService } from './sub-task.service';
import { CreateSubTaskDto } from './dto/create-sub-task.dto';
import { UpdateSubTaskDto } from './dto/update-sub-task.dto';
import { CurrentUser } from 'src/shared/decorators/current-user.decorator';
import { SessionAuthGuard } from 'src/core/guards/session-auth.guard';
import { User } from 'src/app/user/entities/user.entity';

@UseGuards(SessionAuthGuard)
@ApiTags('SubTasks')
@ApiBearerAuth()
@Controller('sub-tasks')
export class SubTaskController {
  constructor(private readonly subTaskService: SubTaskService) {}

  @Get()
  @ApiOperation({ summary: 'Lấy danh sách công việc con theo Task ID' })
  @ApiQuery({ name: 'taskId', required: true, type: String })
  findAllByTask(
    @Query('taskId', ParseUUIDPipe) taskId: string,
    @CurrentUser() user: User,
  ) {
    return this.subTaskService.findAllByTask(taskId, user.id);
  }

  @Post()
  @ApiOperation({ summary: 'Tạo mới một công việc con' })
  create(@Body() dto: CreateSubTaskDto, @CurrentUser() user: User) {
    return this.subTaskService.create(dto, user.id);
  }

  @Patch(':id')
  @ApiOperation({
    summary: 'Cập nhật công việc con (thời gian, trạng thái, tên, người làm)',
  })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateSubTaskDto,
    @CurrentUser() user: User,
  ) {
    return this.subTaskService.update(id, dto, user.id);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Xóa một công việc con' })
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: User) {
    return this.subTaskService.remove(id, user.id);
  }
}
