import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsString } from 'class-validator';
import { BoardJobStatus } from 'src/shared/types/BoardJobStatus.enum';

export class ReviewBoardJobDto {
  @ApiProperty({ enum: BoardJobStatus })
  @IsEnum(BoardJobStatus)
  status: BoardJobStatus;

  @ApiPropertyOptional({ description: 'Nhận xét / lý do đạt hoặc chưa đạt' })
  @IsOptional()
  @IsString()
  feedback?: string;
}
