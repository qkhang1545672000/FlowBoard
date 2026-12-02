// create-sub-task.dto.ts
import {
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
  IsISO8601,
  IsUUID,
  IsNumber,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { SubTaskSource } from '../entities/sub-task.entity';

export class CreateSubTaskDto {
  @ApiProperty({ description: 'ID của Task cha' })
  @IsUUID()
  taskId: string;

  @ApiProperty({ description: 'Tên công việc con' })
  @IsString()
  title: string;

  @ApiPropertyOptional({ description: 'Trạng thái hoàn thành' })
  @IsBoolean()
  @IsOptional()
  completed?: boolean;

  @ApiPropertyOptional({
    description: 'Đánh dấu đầu việc bắt buộc phải thực hiện',
    default: false,
  })
  @IsBoolean()
  @IsOptional()
  isRequired?: boolean;

  @ApiPropertyOptional({
    enum: SubTaskSource,
    description:
      'Nguồn gốc tạo công việc con (TASK_LEADER hoặc BOARD_REQUIRED)',
    default: SubTaskSource.TASK_LEADER,
  })
  @IsEnum(SubTaskSource)
  @IsOptional()
  source?: SubTaskSource;

  @ApiPropertyOptional({ description: 'ID thành viên được giao việc' })
  @IsUUID()
  @IsOptional()
  assigneeId?: string | null;

  @ApiPropertyOptional({ description: 'Thời gian bắt đầu' })
  @IsISO8601()
  @IsOptional()
  startDate?: string | null;

  @ApiPropertyOptional({ description: 'Hạn chót' })
  @IsISO8601()
  @IsOptional()
  dueDate?: string | null;

  @ApiPropertyOptional({ description: 'Thứ tự sắp xếp công việc con' })
  @IsNumber()
  @IsOptional()
  position?: number;
}
