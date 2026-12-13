import type { DepartmentCoursesScope } from './policy';
import type { CourseProjection } from './schema';

export interface CatalogRepository {
  departmentCourses(scope: DepartmentCoursesScope): Promise<readonly CourseProjection[]>;
}
