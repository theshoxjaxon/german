import { type MiddlewareConsumer, Module, type NestModule } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { FriendsController } from './friends.controller';
import { FriendsRepository } from './friends.repository';
import { FriendsService } from './friends.service';

/** Spec 2.5: nothing about friends may be stored by a browser or a shared cache. Runs before the guard, so errors carry it too. */
const privateNoStore = (_req: Request, res: Response, next: NextFunction) => {
  res.setHeader('Cache-Control', 'private, no-store');
  next();
};

@Module({ controllers: [FriendsController], providers: [FriendsRepository, FriendsService], exports: [FriendsService] })
export class FriendsModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(privateNoStore).forRoutes(FriendsController);
  }
}
