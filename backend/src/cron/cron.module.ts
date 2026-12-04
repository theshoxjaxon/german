import { Module } from '@nestjs/common';
import { FriendsModule } from '../friends/friends.module';
import { CronController } from './cron.controller';

@Module({ imports: [FriendsModule], controllers: [CronController] })
export class CronModule {}
