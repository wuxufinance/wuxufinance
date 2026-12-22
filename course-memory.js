// Reuse only course objects actually returned by the authenticated server during this document.
// Keep the existing 30-second checked-document boundary, never persist the lease or extend it locally.
let verified=new WeakMap();
export const COURSE_REUSE_MS=30000;
export function rememberVerifiedCourse(course,now=Date.now()){
 if(course?.catalog_only||course?.locked!==false||course.access?.full!==true)return false;
 const expires=course.access.expires_at,server=Date.parse(course.access.server_time);
 let until=now+COURSE_REUSE_MS;
 if(expires){const end=Date.parse(expires);if(!Number.isFinite(end))return false;until=Math.min(until,end,Number.isFinite(server)?now+end-server:end);}
 if(until<=now)return false;
 verified.set(course,{at:now,until});return true;
}
export function canUseVerifiedCourse(course,now=Date.now()){
 const entry=course&&verified.get(course);
 return !!entry&&course.locked===false&&course.access?.full===true&&now>=entry.at&&now<entry.until&&(!course.access.expires_at||Date.parse(course.access.expires_at)>now);
}
export function forgetVerifiedCourse(course){if(course)verified.delete(course);}
export function clearVerifiedCourses(){verified=new WeakMap();}
