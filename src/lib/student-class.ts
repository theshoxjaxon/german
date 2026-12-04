/**
 * PRIVACY (rule P0: nobody sees another user unless they are accepted friends).
 * The ONE frontend switch for the old class layer (Class tab, class leaderboard, old cheers,
 * "Let's study together"). false = hidden from students and guests. Nothing is deleted; to bring
 * it back set true here AND in backend/src/common/student-class.guard.ts.
 */
export const STUDENT_CLASS_VISIBLE = false;
