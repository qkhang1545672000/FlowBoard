import { Module } from '@nestjs/common';
import { BoardJobService } from './board-job.service';
import { BoardJobController } from './board-job.controller';
import { WorkspaceModule } from '../workspace/workspace.module';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Board } from '../board/entities/board.entity';
import { CloudinaryModule } from '../cloudinary/cloudinary.module';
import { BoardJobFile } from './entities/board-job-file.entity';
import { BoardJob } from './entities/board-job.entity';
import { BoardModule } from '../board/board.module';
import { BoardMember } from '../board/entities/board-member.entity';
import { WorkspaceMember } from '../workspace/entities/workspace-member.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Board,
      BoardJobFile,
      BoardJob,
      BoardMember,
      WorkspaceMember,
    ]),
    BoardJobModule,
    WorkspaceModule,
    CloudinaryModule,
    BoardModule,
  ],
  controllers: [BoardJobController],
  providers: [BoardJobService],
})
export class BoardJobModule {}
