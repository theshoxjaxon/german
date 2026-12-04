import { type CanActivate, type ExecutionContext, Injectable, NotFoundException } from '@nestjs/common';

/**
 * PRIVACY (rule P0: nobody sees another user unless they are accepted friends).
 * The ONE backend switch for the old class layer (class list, old cheers, "Let's study together").
 * false = hidden from students: those routes answer 404 like an unknown route, and the state
 * payload carries no cheers. Admins keep them. To bring it back: set true here AND in
 * src/lib/student-class.ts. Nothing is deleted: tables, data and admin pages stay as they were.
 */
export const STUDENT_CLASS_VISIBLE = false;

/** On the old class, cheers and study controllers. Runs after the global SessionGuard, which sets req.user. */
@Injectable()
export class StudentClassGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    if (STUDENT_CLASS_VISIBLE) return true;
    const req = context.switchToHttp().getRequest<{ user?: { role?: string }; method: string; originalUrl?: string; url: string }>();
    if (req.user?.role === 'admin') return true;
    throw new NotFoundException(`Cannot ${req.method} ${(req.originalUrl ?? req.url).split('?')[0]}`);
  }
}
