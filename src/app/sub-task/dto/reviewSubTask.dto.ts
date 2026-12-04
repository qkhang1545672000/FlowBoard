import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsString } from 'class-validator';
import { SubTaskStatus } from 'src/shared/types/sub-task-status.enum';

export class ReviewSubTaskDto {
  @ApiPropertyOptional({ enum: SubTaskStatus })
  @IsOptional()
  @IsEnum(SubTaskStatus)
  status?: SubTaskStatus;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  feedback?: string | null;
}
