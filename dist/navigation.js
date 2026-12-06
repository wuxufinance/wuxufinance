// Only reuse the current document briefly; protected actions still validate server access.
export function canReuseCourse(course,previous,next,checkedAt,now=Date.now()){
 const expires=course.access?.expires_at;
 return previous.view==='course'&&next.view==='course'&&previous.course.id===course.id&&next.course.id===course.id
  &&now-checkedAt>=0&&now-checkedAt<30000&&(!expires||Date.parse(expires)>now);
}
