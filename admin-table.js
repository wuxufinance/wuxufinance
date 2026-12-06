const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function adminTableHTML(headers,rows){return '<div class="table-scroll" data-admin-table><table><thead><tr>'+headers.map(h=>'<th scope="col">'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.join('')+'</tbody></table></div>';}
// Pagination only changes presentation. All records and their detail disclosures remain available.
export function mountAdminTable(root,{searchLabel='搜索记录',pageSize=10}={}){
 const wrap=root.querySelector('[data-admin-table]');if(!wrap)return;
 const rows=[...wrap.querySelectorAll('tbody > tr')],searchTexts=rows.map(r=>r.textContent.toLocaleLowerCase());let page=0;
 const controls=document.createElement('div');controls.className='admin-list-controls';controls.innerHTML='<label>'+esc(searchLabel)+'<input type="search" data-record-search placeholder="输入关键词筛选"></label><label>每页条数<select data-record-size><option value="10">10</option><option value="25">25</option><option value="50">50</option></select></label>';
 const footer=document.createElement('div');footer.className='admin-pagination';footer.innerHTML='<span role="status" aria-live="polite"></span><div><button type="button" class="button secondary compact" data-record-prev>上一页</button><button type="button" class="button secondary compact" data-record-next>下一页</button></div>';
 const empty=document.createElement('p');empty.className='empty-state';empty.textContent='暂无符合条件的记录。';wrap.before(controls);wrap.after(empty,footer);
 const input=controls.querySelector('input'),size=controls.querySelector('select'),prev=footer.querySelector('[data-record-prev]'),next=footer.querySelector('[data-record-next]');for(const option of size.options)option.selected=Number(option.value)===pageSize;
 function draw(){const query=input.value.trim().toLocaleLowerCase(),matches=rows.filter((r,i)=>!query||searchTexts[i].includes(query)),pages=Math.max(1,Math.ceil(matches.length/pageSize));page=Math.min(page,pages-1);const visible=new Set(matches.slice(page*pageSize,(page+1)*pageSize));rows.forEach(r=>r.hidden=!visible.has(r));empty.hidden=matches.length>0;wrap.hidden=matches.length===0;prev.disabled=page===0;next.disabled=page>=pages-1;footer.querySelector('[role=status]').textContent='共 '+matches.length+' 条 · 第 '+(page+1)+' / '+pages+' 页';}
 input.addEventListener('input',()=>{page=0;draw();});size.addEventListener('change',()=>{pageSize=Number(size.value);page=0;draw();});
 const turn=delta=>{page+=delta;draw();controls.scrollIntoView?.({block:'nearest'});};prev.addEventListener('click',()=>turn(-1));next.addEventListener('click',()=>turn(1));draw();
}
