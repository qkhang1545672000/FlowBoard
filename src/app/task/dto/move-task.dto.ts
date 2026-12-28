import { IsEmpty, IsNotEmpty, IsNumber, IsUUID } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class MoveTaskDto {
  @ApiProperty({ description: 'ID của Column đích' })
  @IsUUID()
  @IsNotEmpty()
  columnId: string;

  @ApiProperty({ description: 'Vị trí position mới' })
  @IsNumber()
  @IsNotEmpty()
  position: number;

  // @ApiProperty({ description: 'ID của board' })
  // @IsUUID()
  // @IsEmpty()
  // boardId: string;

  // @ApiProperty({ description: 'ID của task' })
  // @IsUUID()
  // @IsEmpty()
  // taskId: string;
}
