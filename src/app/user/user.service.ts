import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { User } from 'src/app/user/entities/user.entity';
import { apiNotFound } from 'src/shared/helpers/api-i18n';
import { Repository } from 'typeorm';
import { SessionAuthService } from '../auth/session-auth/session-auth.service';

@Injectable()
export class UserService {
  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    private readonly sessionAuthService: SessionAuthService,
  ) {}
  async verifyUser(email: string) {
    const user = await this.userRepository.findOne({
      where: { email: email },
    });

    if (!user) {
      apiNotFound('errors.common.userNotFound');
    }

    return this.userRepository.update({ id: user.id }, { emailVerified: true });
  }

  getUser(id: string) {
    return this.userRepository.findOne({ where: { id } });
  }

  saveUser(user: User) {
    return this.userRepository.save(user);
  }
}
