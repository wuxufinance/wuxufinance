export const courseSeries=[
 {id:'fund-management',title:'专业基金经理与资产管理实战课程',total:30,label:'旗舰核心课程',description:'投资研究、资产配置与风险管理体系。'},
 {id:'valuation-modeling',title:'企业估值与并购建模实战课程',total:30,label:'企业估值与建模',description:'三表联动、企业估值与并购分析。'},
  {id:'foundations',title:'金融经济学基础总课程',total:40,label:'基础总课程',description:'从货币、信用与利率，到全球金融经济学综合实战。'},
  {id:'personal-wealth',title:'专业个人投资者与长期财富管理实战课程',total:30,label:'个人财富管理进阶',description:'以个人和家庭为中心，建立可以长期执行的财富管理体系。'},
  {id:'global-macro',title:'全球宏观投资研究实战课程',total:30,label:'全球宏观研究进阶',description:'建立经济数据库、宏观研究、跨资产分析与投资决策体系。'}
];
export function registerSeries(courses){for(const c of courses){if(c.series&&!courseSeries.some(s=>s.id===c.series))courseSeries.push({id:c.series,title:c.series_title||c.series,total:courses.filter(v=>v.series===c.series).length,label:'课程系列',description:''});}}
export const seriesOf=c=>courseSeries.find(s=>s.id===c.series)||(c.series?{id:c.series,title:c.series_title||c.series,total:0}:courseSeries.find(s=>s.id==='foundations'));
export const lessonNumber=c=>Number.isInteger(c.lesson)?c.lesson:c.id;
export const courseCaption=c=>seriesOf(c).title+' · 第'+lessonNumber(c)+'讲';
export const seriesGroups=courses=>courseSeries.map(s=>({...s,courses:courses.filter(c=>seriesOf(c).id===s.id).sort((a,b)=>lessonNumber(a)-lessonNumber(b))})).filter(s=>s.courses.length);

export const publicSeriesUrl=c=>new URL('courses/'+seriesOf(c).id+'/',import.meta.url).href;
export const publicCourseUrl=c=>new URL('courses/'+seriesOf(c).id+'/lesson-'+String(lessonNumber(c)).padStart(2,'0')+'/',import.meta.url).href;
