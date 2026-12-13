import type { Actor } from '@/lib/auth';
import type { CourseDto } from './dto';

export interface CatalogService {
  departmentCourses(actor: Actor<'ADMIN'>, departmentId: string): Promise<readonly CourseDto[]>;
}
