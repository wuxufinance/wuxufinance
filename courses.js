import {rememberVerifiedCourse,clearVerifiedCourses} from './course-memory.js?v=20261206-opt1';
import {registerSeries} from './course-series.js?v=20261206-opt1';
// Course bodies are delivered by the permission-checked backend after login.
export const courses=[];
export const sources=[];
export function setCurriculum(data){clearVerifiedCourses();for(const course of data.courses)rememberVerifiedCourse(course);registerSeries(data.courses);courses.splice(0,courses.length,...data.courses);sources.splice(0,sources.length,...data.sources);}
