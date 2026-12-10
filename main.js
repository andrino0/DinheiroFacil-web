import OneSignal from '@onesignal/capacitor-plugin';
import { App } from '@capacitor/app';
import { createClient } from '@supabase/supabase-js';
import { CapacitorUpdater } from '@capgo/capacitor-updater';
import { LocalNotifications } from '@capacitor/local-notifications';

const APP_VERSION='4.2.9';

function isNewerVersion(candidate,current){
 const valid=value=>typeof value==='string'&&/^\d+\.\d+\.\d+$/.test(value);
 if(!valid(candidate)||!valid(current))return false;
 const a=candidate.split('.').map(Number),b=current.split('.').map(Number);
 for(let i=0;i<3;i++){if(a[i]>b[i])return true;if(a[i]<b[i])return false}
 return false;
}

const $=id=>document.getElementById(id), money=n=>Number(n||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const cats={Despesa:['Compras','Alimentação','Moradia','Transporte','Saúde','Lazer','Educação','Contas','Outros'],Receita:['Vendas','Salário','Serviços','Investimentos','Presente','Outros']};
let data=[],budgets={},planned=[],kind='Despesa',editing=null,pinHash=null,activeDataUserId=null;
const userStorageKey=name=>activeDataUserId?`df_user_${activeDataUserId}_${name}`:null;
const today=new Date(), iso=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
$('date').value=iso(today);$('month').value=iso(today).slice(0,7);$('budgetMonth').value=iso(today).slice(0,7);$('plannedDate').value=iso(today);
async function hash(s){const b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('meu-dinheiro-v1:'+s));return [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('')}
function save(){const key=userStorageKey('transactions');if(key)localStorage.setItem(key,JSON.stringify(data))}
function saveBudgets(){const key=userStorageKey('budgets');if(key)localStorage.setItem(key,JSON.stringify(budgets))}
function categories(){ $('category').innerHTML=cats[kind].map(c=>`<option>${c}</option>`).join('')}
function fillBudgetCategories(){ $('budgetCategory').innerHTML=cats.Despesa.map(c=>`<option>${c}</option>`).join('')}
function setKind(k){kind=k;$('expenseType').classList.toggle('active',k==='Despesa');$('incomeType').classList.toggle('active',k==='Receita');categories()}
$('expenseType').onclick=()=>setKind('Despesa');$('incomeType').onclick=()=>setKind('Receita');
function totals(list){return list.reduce((o,t)=>(o[t.type]+=Number(t.value)||0,o),{Receita:0,Despesa:0})}
function monthData(){const m=$('month').value;return data.filter(x=>String(x.date||'').slice(0,7)===m)}
function savePlanned(){const key=userStorageKey('planned');if(key)localStorage.setItem(key,JSON.stringify(planned))}
function fillPlannedCategories(){const type=$('plannedType').value;$('plannedCategory').innerHTML=cats[type].map(c=>`<option>${c}</option>`).join('')}
$('plannedType').onchange=fillPlannedCategories;
function monthDates(month){const [y,m]=month.split('-').map(Number);return {year:y,month:m,days:new Date(y,m,0).getDate()}}
function plannedForMonth(month){const {year,month:m,days}=monthDates(month);return planned.filter(x=>{const start=String(x.date||'').slice(0,7);return x.recurring?month>=start:start===month}).map(x=>{if(!x.recurring)return {...x,forecastDate:x.date};const day=Math.min(Number(String(x.date).slice(8,10))||1,days);return {...x,forecastDate:`${year}-${String(m).padStart(2,'0')}-${String(day).padStart(2,'0')}`}})}
function renderForecast(){
 const m=$('month').value,md=monthData(),actual=totals(md),future=plannedForMonth(m),ft=totals(future),projectedIncome=actual.Receita+ft.Receita,projectedExpenses=actual.Despesa+ft.Despesa,projected=projectedIncome-projectedExpenses;
 $('plannedList').innerHTML=planned.length?planned.map(x=>`<div class="item"><div class="bubble">${x.type==='Receita'?'↙':'↗'}</div><div class="itemmain"><b>${esc(x.description)}</b><small>${esc(x.category)} • ${String(x.date).split('-').reverse().join('/')} ${x.recurring?'• mensal':''}</small></div><div class="amount ${x.type==='Receita'?'green':'red'}">${money(x.value)}<div style="text-align:right;margin-top:5px"><button class="danger small" data-planned-del="${esc(x.id)}">Excluir</button></div></div></div>`).join(''):'<div class="empty">Nenhuma conta ou receita prevista cadastrada.</div>';
 $('projectionSummary').innerHTML=`<div class="reportgrid"><div class="reportbox"><small>Saldo real do mês</small><b>${money(actual.Receita-actual.Despesa)}</b></div><div class="reportbox"><small>Previsões líquidas</small><b>${money(ft.Receita-ft.Despesa)}</b></div><div class="reportbox"><small>Resultado estimado</small><b class="${projected>=0?'green':'red'}">${money(projected)}</b></div></div><p class="notice" style="margin-top:9px">Projeção considera lançamentos realizados no mês selecionado e previsões cadastradas com vencimento nesse mês. Não é saldo bancário nem dinheiro já disponível.</p>`;
 const limits=Object.values(budgets[m]||{}).reduce((a,v)=>a+(Number(v)||0),0),spent=actual.Despesa,remaining=Math.max(0,limits-spent),now=new Date(),same=m===iso(now).slice(0,7),daysLeft=same?Math.max(1,new Date(now.getFullYear(),now.getMonth()+1,0).getDate()-now.getDate()+1):monthDates(m).days;
 if(limits>0){const safe=remaining/daysLeft;$('dailySafeSpend').innerHTML=`<div class="reportbox"><small>Limite total restante ÷ dias restantes</small><b class="green">${money(safe)} por dia</b><p class="notice">Cálculo baseado na soma dos limites de categorias cadastrados e nos gastos realizados. É uma referência de orçamento, não uma garantia de saldo.</p></div>`}else{$('dailySafeSpend').innerHTML='<p class="notice">Cadastre limites mensais de gastos para calcular uma referência de quanto ainda pode gastar por dia.</p>'}
}

function renderHistory(){
 const current=iso(new Date()).slice(0,7),select=$('historyMonth'),previous=select.value;
 const months=[...new Set([current,...data.map(x=>String(x.date||'').slice(0,7)).filter(x=>/^\d{4}-\d{2}$/.test(x))])].sort().reverse();
 select.innerHTML=months.map(m=>{const [y,mo]=m.split('-').map(Number),label=new Date(y,mo-1,1).toLocaleDateString('pt-BR',{month:'long',year:'numeric'}),suffix=m===current?' • mês atual':'';return '<option value="'+m+'">'+label.charAt(0).toUpperCase()+label.slice(1)+suffix+'</option>'}).join('');
 select.value=months.includes(previous)?previous:current;
 const selected=select.value,q=$('search').value.toLocaleLowerCase('pt-BR');
 const monthList=data.filter(x=>String(x.date||'').slice(0,7)===selected);
 const list=monthList.filter(x=>(x.description+' '+x.category).toLocaleLowerCase('pt-BR').includes(q)).sort((a,b)=>String(b.date).localeCompare(String(a.date))||(b.created||0)-(a.created||0));
 const t=totals(monthList),result=t.Receita-t.Despesa;
 $('historySummary').innerHTML='<div class="reportgrid"><div class="reportbox"><small>Receitas</small><b class="green">'+money(t.Receita)+'</b></div><div class="reportbox"><small>Despesas</small><b class="red">'+money(t.Despesa)+'</b></div><div class="reportbox"><small>Resultado</small><b class="'+(result>=0?'green':'red')+'">'+money(result)+'</b></div></div>';
 $('count').textContent=list.length+' de '+monthList.length+' lançamento(s)';
 $('history').innerHTML=list.map(x=>'<div class="item"><div class="bubble">'+(x.type==='Receita'?'↙':'↗')+'</div><div class="itemmain"><b>'+esc(x.description)+'</b><small>'+esc(x.category)+' • '+String(x.date).split('-').reverse().join('/')+'</small></div><div class="amount '+(x.type==='Receita'?'green':'red')+'">'+(x.type==='Receita'?'+':'−')+money(x.value)+'<div class="row" style="justify-content:flex-end;margin-top:5px"><button class="secondary small" data-edit="'+esc(x.id)+'">Editar</button><button class="danger small" data-del="'+esc(x.id)+'">Excluir</button></div></div></div>').join('')||'<div class="empty">Nenhum lançamento neste mês. Os registros dos meses anteriores continuam guardados no histórico.</div>';
}
function render(){
 const t=totals(data);$('balance').textContent=money(t.Receita-t.Despesa);$('income').textContent=money(t.Receita);$('expenses').textContent=money(t.Despesa);
 const m=$('month').value, md=monthData(), mt=totals(md);
 $('monthSummary').innerHTML=`<div style="display:flex;justify-content:space-between;margin:8px 0"><span>Receitas</span><b class="green">${money(mt.Receita)}</b></div><div style="display:flex;justify-content:space-between;margin:8px 0"><span>Despesas</span><b class="red">${money(mt.Despesa)}</b></div><div style="display:flex;justify-content:space-between;margin:8px 0"><span>Resultado</span><b>${money(mt.Receita-mt.Despesa)}</b></div>`;
 const groups={};md.filter(x=>x.type==='Despesa').forEach(x=>groups[x.category]=(groups[x.category]||0)+Number(x.value||0));
 const max=Math.max(1,...Object.values(groups));$('categoryChart').innerHTML=Object.entries(groups).sort((a,b)=>b[1]-a[1]).map(([c,v])=>`<div class="barrow"><span>${esc(c)}</span><div class="track"><div class="fill" style="width:${v/max*100}%"></div></div><b>${money(v)}</b></div>`).join('')||'<p class="notice">Cadastre despesas para visualizar os gastos por categoria.</p>';
 renderHistory();
 renderBudgets();renderReports();renderIntelligentSummary();renderForecast();
}
function renderBudgets(){
 const m=$('budgetMonth').value, monthExpenses=data.filter(x=>x.type==='Despesa'&&String(x.date||'').slice(0,7)===m);
 const spent={};monthExpenses.forEach(x=>spent[x.category]=(spent[x.category]||0)+(Number(x.value)||0));
 const list=budgets[m]||{};
 const entries=Object.entries(list).filter(([c,v])=>Number(v)>0);
 $('budgetList').innerHTML=entries.length?entries.sort((a,b)=>a[0].localeCompare(b[0])).map(([c,limit])=>{
  const used=spent[c]||0,pct=Number(limit)>0?used/Number(limit)*100:0,over=used>Number(limit);
  return `<div class="budgetline"><div class="budgetmeta"><b>${esc(c)}</b><span class="${over?'red':'green'}">${money(used)} / ${money(Number(limit))}</span></div><div class="track"><div class="fill ${over?'over':''}" style="width:${Math.min(100,pct)}%"></div></div><div class="row between" style="margin-top:7px"><span class="notice ${over?'red':'muted'}">${over?'Limite ultrapassado':`Restam ${money(Number(limit)-used)}`}</span><button class="danger small" data-budget-del="${esc(c)}">Remover</button></div></div>`;
 }).join(''):'<div class="empty">Defina limites para acompanhar seus gastos neste mês.</div>';
}
function renderReports(){
 const md=monthData(),t=totals(md),result=t.Receita-t.Despesa;
 $('reportSummary').innerHTML=`<div class="reportgrid"><div class="reportbox"><small>Receitas</small><b class="green">${money(t.Receita)}</b></div><div class="reportbox"><small>Despesas</small><b class="red">${money(t.Despesa)}</b></div><div class="reportbox"><small>Resultado</small><b>${money(result)}</b></div></div>`;
 const months=[];const [yy,mm]=($('month').value||iso(today).slice(0,7)).split('-').map(Number);for(let i=5;i>=0;i--){const d=new Date(yy,mm-1-i,1);months.push(`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`)}
 const vals=months.map(m=>{const z=totals(data.filter(x=>String(x.date||'').slice(0,7)===m));return {m,...z}}),max=Math.max(1,...vals.flatMap(x=>[x.Receita,x.Despesa]));
 $('monthlyComparison').innerHTML=`<div class="monthBars">${vals.map(x=>`<div class="monthCol"><div class="barPair"><div class="monthBar" title="Receitas: ${money(x.Receita)}" style="height:${Math.max(2,x.Receita/max*100)}%;background:#22a06b"></div><div class="monthBar" title="Despesas: ${money(x.Despesa)}" style="height:${Math.max(2,x.Despesa/max*100)}%;background:#d9534f"></div></div><span class="monthLabel">${x.m.slice(5)}/${x.m.slice(2,4)}</span></div>`).join('')}</div><div class="chartLegend"><span><i class="legendSwatch" style="background:#22a06b"></i>Receitas</span><span><i class="legendSwatch" style="background:#d9534f"></i>Despesas</span></div>`;
 const groups={};md.filter(x=>x.type==='Despesa').forEach(x=>groups[x.category]=(groups[x.category]||0)+(Number(x.value)||0));
 const entries=Object.entries(groups).sort((a,b)=>b[1]-a[1]),total=entries.reduce((a,x)=>a+x[1],0),palette=['#0b8055','#d8892b','#b56ac5','#2588b5','#6eaa55','#d9534f','#8b9aa5','#c1a34a'];let cursor=0;
 const stops=entries.map(([c,v],i)=>{const a=cursor;cursor+=total?v/total*100:0;return `${palette[i%palette.length]} ${a}% ${cursor}%`}).join(',');
 $('categoryDonut').innerHTML=total?`<div class="donut" style="background:conic-gradient(${stops})"><div class="donutCenter">Total gasto<b>${money(total)}</b></div></div>`:'<p class="notice">Não há despesas neste mês para formar o gráfico.</p>';
 $('reportCategories').innerHTML=entries.map(([c,v],i)=>`<div class="legendRow"><span class="legendDot" style="background:${palette[i%palette.length]}"></span><span style="flex:1">${esc(c)}</span><b>${money(v)}</b><span class="muted">${total?(v/total*100).toFixed(1).replace('.',','):'0'}%</span></div>`).join('')||'';
}
function renderIntelligentSummary(){
 const selected=$('month').value||iso(new Date()).slice(0,7);
 const [year,month]=selected.split('-').map(Number);
 const prevDate=new Date(year,month-2,1);
 const previous=`${prevDate.getFullYear()}-${String(prevDate.getMonth()+1).padStart(2,'0')}`;
 const current=totals(data.filter(x=>String(x.date||'').slice(0,7)===selected));
 const prior=totals(data.filter(x=>String(x.date||'').slice(0,7)===previous));
 const delta=current.Despesa-prior.Despesa;
 const pct=prior.Despesa>0?(delta/prior.Despesa)*100:null;
 const comparison=prior.Despesa===0
  ? (current.Despesa>0?'Não há despesas no mês anterior para comparar.':'Sem despesas registradas nos dois meses.')
  : (delta>0?`As despesas aumentaram ${Math.abs(pct).toFixed(1).replace('.',',')}% em relação ao mês anterior.`:delta<0?`As despesas diminuíram ${Math.abs(pct).toFixed(1).replace('.',',')}% em relação ao mês anterior.`:'As despesas ficaram iguais ao mês anterior.');
 const expenseChange=prior.Despesa===0?'':(delta>0?'red':'green');
 const groups={};
 data.filter(x=>x.type==='Despesa').forEach(x=>{
  const key=String(x.date||'').slice(0,7);
  if(key<selected) groups[key]=groups[key]||{};
  if(groups[key]) groups[key][x.category]=(groups[key][x.category]||0)+(Number(x.value)||0);
 });
 const [sy,sm]=selected.split('-').map(Number);
 const historyMonths=[];
 for(let i=1;i<=3;i++){
  const d=new Date(sy,sm-1-i,1);
  historyMonths.push(`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`);
 }
 const categories=[...new Set(data.filter(x=>x.type==='Despesa').map(x=>x.category))];
 const alerts=[];
 for(const category of categories){
  const values=historyMonths.map(monthKey=>Number(groups[monthKey]?.[category]||0));
  const average=values.reduce((a,v)=>a+v,0)/3;
  const spent= data.filter(x=>x.type==='Despesa'&&x.category===category&&String(x.date||'').slice(0,7)===selected).reduce((a,x)=>a+(Number(x.value)||0),0);
  if(average>=50 && spent>average*1.3 && spent-average>=50){
   alerts.push({category,spent,average,difference:spent-average});
  }
 }
 alerts.sort((a,b)=>b.difference-a.difference);
 $('intelligentSummary').innerHTML=`
  <div class="reportgrid">
   <div class="reportbox"><small>Despesas no mês</small><b class="red">${money(current.Despesa)}</b></div>
   <div class="reportbox"><small>Mês anterior</small><b>${money(prior.Despesa)}</b></div>
   <div class="reportbox"><small>Variação</small><b class="${expenseChange}">${prior.Despesa>0?(delta>0?'+':'')+pct.toFixed(1).replace('.',',')+'%':'—'}</b></div>
  </div>
  <p class="notice" style="margin-top:10px">${comparison}</p>
  <h3 style="font-size:14px;margin:16px 0 8px">Atenção aos gastos por categoria</h3>
  ${alerts.length?alerts.map(a=>`<div class="budgetline"><div class="budgetmeta"><b>${esc(a.category)}</b><span class="red">Acima da média</span></div><div class="notice">Neste mês: ${money(a.spent)} • Média dos 3 meses anteriores: ${money(a.average)} • Diferença: ${money(a.difference)}</div></div>`).join(''):'<p class="notice">Nenhuma categoria ultrapassou em mais de 30% a média dos três meses anteriores (com diferença mínima de R$ 50,00). Os alertas aparecem quando há histórico suficiente.</p>'}
  <p class="notice" style="margin-top:10px">Comparação baseada somente nos lançamentos registrados neste aparelho/conta. Meses sem lançamentos entram como zero na média; os alertas exigem média anterior de pelo menos R$ 50,00.</p>`;
}

function esc(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function parseAmount(s){return Number(String(s).trim().replace(/\s/g,'').replace(/\./g,'').replace(',','.'))}
$('txForm').onsubmit=e=>{e.preventDefault();const value=parseAmount($('amount').value);if(!Number.isFinite(value)||value<=0){alert('Informe um valor válido.');return}const tx={id:editing||crypto.randomUUID(),type:kind,description:$('description').value.trim(),value,category:$('category').value,date:$('date').value,created:Date.now()};if(editing)data=data.map(x=>x.id===editing?tx:x);else data.push(tx);save();resetForm();render()};
function resetForm(){editing=null;$('formTitle').textContent='Adicionar lançamento';$('saveBtn').textContent='＋ Adicionar';$('cancelEdit').classList.add('hidden');$('txForm').reset();$('date').value=iso(today);setKind('Despesa')}
$('cancelEdit').onclick=resetForm;
$('history').onclick=e=>{const del=e.target.dataset.del,edit=e.target.dataset.edit;if(del){if(confirm('Excluir este lançamento?')){data=data.filter(x=>x.id!==del);save();render()}}if(edit){const x=data.find(t=>t.id===edit);if(!x)return;editing=x.id;setKind(x.type);$('description').value=x.description;$('amount').value=Number(x.value).toFixed(2).replace('.',',');$('category').value=x.category;$('date').value=x.date;$('formTitle').textContent='Editar lançamento';$('saveBtn').textContent='Salvar alterações';$('cancelEdit').classList.remove('hidden');navigatePage('home');window.scrollTo({top:0,behavior:'smooth'})}};
$('budgetList').onclick=e=>{const c=e.target.dataset.budgetDel;if(c&&confirm(`Remover o limite de ${c}?`)){const m=$('budgetMonth').value;if(budgets[m]){delete budgets[m][c];if(!Object.keys(budgets[m]).length)delete budgets[m];saveBudgets();renderBudgets()}}};
$('budgetForm').onsubmit=e=>{e.preventDefault();const m=$('budgetMonth').value,c=$('budgetCategory').value,v=parseAmount($('budgetAmount').value);if(!m||!Number.isFinite(v)||v<=0){alert('Informe mês e limite válido.');return}budgets[m]=budgets[m]||{};budgets[m][c]=v;saveBudgets();$('budgetAmount').value='';renderBudgets();alert('Limite mensal salvo!')};
$('plannedForm').onsubmit=e=>{e.preventDefault();const value=parseAmount($('plannedAmount').value),description=$('plannedDescription').value.trim(),date=$('plannedDate').value;if(!description||!date||!Number.isFinite(value)||value<=0){alert('Confira descrição, data e valor.');return}planned.push({id:crypto.randomUUID(),description,type:$('plannedType').value,value,category:$('plannedCategory').value,date,recurring:$('plannedRecurring').checked});savePlanned();$('plannedForm').reset();$('plannedDate').value=iso(today);fillPlannedCategories();renderForecast();alert('Previsão cadastrada! Ela não altera seu saldo real.')};
$('plannedList').onclick=e=>{const id=e.target.dataset.plannedDel;if(id&&confirm('Excluir esta previsão?')){planned=planned.filter(x=>x.id!==id);savePlanned();renderForecast()}};
$('month').onchange=render;$('historyMonth').onchange=renderHistory;$('search').oninput=renderHistory;$('budgetMonth').onchange=()=>{renderBudgets();renderForecast()};
function csvCell(v){return '"'+String(v??'').replace(/"/g,'""')+'"'}
$('csvBtn').onclick=()=>{
 const rows=[['Data','Tipo','Descrição','Categoria','Valor (R$)'],...data.slice().sort((a,b)=>String(a.date).localeCompare(String(b.date))).map(x=>[x.date,x.type,x.description,x.category,Number(x.value).toFixed(2).replace('.',',')])];
 const csv='\uFEFF'+rows.map(r=>r.map(csvCell).join(';')).join('\\r\\n');
 const blob=new Blob([csv],{type:'text/csv;charset=utf-8;'});
 downloadOrShare(blob,'dinheiro-facil-lancamentos.csv','text/csv');
};
function downloadOrShare(blob,filename,mime){
 const file=new File([blob],filename,{type:mime});
 if(navigator.share&&navigator.canShare&&navigator.canShare({files:[file]})){
  navigator.share({files:[file],title:filename}).catch(()=>{});
  return;
 }
 const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=filename;a.style.display='none';document.body.appendChild(a);a.click();
 setTimeout(()=>{URL.revokeObjectURL(url);a.remove();},30000);
 setTimeout(()=>alert(`Se o arquivo não aparecer automaticamente, procure por "${filename}" na pasta Downloads. Em alguns celulares, o navegador pode pedir autorização para salvar ou compartilhar o arquivo.`),500);
}
$('exportBtn').onclick=()=>{
 const backup=JSON.stringify({app:'Dinheiro Fácil',version:4,transactions:data,budgets:budgets,planned:planned},null,2);
 const blob=new Blob([backup],{type:'application/json;charset=utf-8'});
 downloadOrShare(blob,'dinheiro-facil-backup.json','application/json');
};
$('importBtn').onclick=()=>$('fileInput').click();
$('fileInput').onchange=async e=>{try{if(!e.target.files||!e.target.files[0])return;const j=JSON.parse(await e.target.files[0].text());if(!Array.isArray(j.transactions))throw Error();if(confirm('Importar backup? Os lançamentos atuais e os limites mensais serão substituídos.')){data=j.transactions.filter(x=>x&&['Receita','Despesa'].includes(x.type)&&Number.isFinite(Number(x.value))&&Number(x.value)>0);budgets=j.budgets&&typeof j.budgets==='object'?j.budgets:{};planned=Array.isArray(j.planned)?j.planned.filter(x=>x&&x.id&&['Receita','Despesa'].includes(x.type)&&Number.isFinite(Number(x.value))&&Number(x.value)>0&&x.date):[];save();saveBudgets();savePlanned();render();alert('Backup importado com sucesso!')}}catch{alert('Arquivo de backup inválido.')}e.target.value=''};

async function copyPixKey(){
 const key='+5553991086944';
 let copied=false;
 try{if(navigator.clipboard&&navigator.clipboard.writeText){await navigator.clipboard.writeText(key);copied=true;}}catch(err){copied=false;}
 if(!copied){
  try{
   const area=document.createElement('textarea');area.value=key;area.setAttribute('readonly','');
   area.style.position='fixed';area.style.left='-9999px';area.style.top='0';
   document.body.appendChild(area);area.focus();area.select();area.setSelectionRange(0,area.value.length);
   copied=document.execCommand('copy');area.remove();
  }catch(err){copied=false;}
 }
 if(copied)alert('Chave PIX copiada com sucesso! Confira o nome do destinatário no banco antes de confirmar a transferência.');
 else window.prompt('Não foi possível copiar automaticamente. Pressione e segure a chave abaixo para copiá-la:',key);
}
$('copyPixBtn').onclick=copyPixKey;
$('publicCopyPixBtn').onclick=copyPixKey;
 

const ANNOUNCEMENTS_URL='https://mubchnndtllytgdfmolz.supabase.co';
const ANNOUNCEMENTS_KEY='sb_publishable_PdvGmLI4Eheiq5dBqsUM1w_5BB5nuGd';
const authClient=createClient(ANNOUNCEMENTS_URL,ANNOUNCEMENTS_KEY,{auth:{autoRefreshToken:true,persistSession:true,detectSessionInUrl:false}});
// No Android, a confirmação e a recuperação retornam diretamente ao app.
// Na versão web, continuam retornando ao endereço HTTPS publicado.
const AUTH_DEEP_LINK='dinheirofacil://auth-callback';const isNativeApp=()=>Boolean(window.Capacitor?.isNativePlatform?.());
const AUTH_REDIRECT_URL=isNativeApp()?AUTH_DEEP_LINK:(window.location.origin+window.location.pathname);
async function completeAuthCallback(rawUrl){
 try{
  const url=new URL(rawUrl),params=new URLSearchParams(url.search);  for(const [key,value] of new URLSearchParams(url.hash.replace(/^#/,'')).entries())if(!params.has(key))params.set(key,value);
  const recovery=params.get('type')==='recovery';
  const authError=params.get('error_description')||params.get('error')||params.get('error_code');
  if(authError){showAuthGate('Não foi possível confirmar o e-mail: '+authError);return true;}
  let result;
  const code=params.get('code'),accessToken=params.get('access_token'),refreshToken=params.get('refresh_token');
  if(code){result=await authClient.auth.exchangeCodeForSession(code)}
  else if(accessToken&&refreshToken){result=await authClient.auth.setSession({access_token:accessToken,refresh_token:refreshToken})}
  else return false;
  if(result.error)throw result.error;
  currentAuthSession=result.data.session;
  if(recovery){showAuthGate();setAuthMode('recovery');$('authMessage').textContent='Link validado. Escolha uma nova senha.';$('authMessage').className='notice auth-success';}
  else if(currentAuthSession?.user?.email_confirmed_at)await continueAfterAuth();
  else{await authClient.auth.signOut();currentAuthSession=null;showAuthGate('O e-mail ainda não foi confirmado. Abra o link enviado para sua caixa de entrada antes de entrar.');}
  return true;
 }catch(error){showAuthGate(error?.message||'Não foi possível concluir a confirmação. Entre novamente.');return true;}
}
async function setupNativeAuthLinks(){
 if(!isNativeApp())return;
 try{
  await App.addListener('appUrlOpen',({url})=>{if(url?.startsWith(AUTH_DEEP_LINK))completeAuthCallback(url)});
  const launch=await App.getLaunchUrl();
  if(launch?.url?.startsWith(AUTH_DEEP_LINK))await completeAuthCallback(launch.url);
 }catch(error){console.warn('Retorno de confirmação por link não foi inicializado:',error)}
}
async function handleWebAuthCallback(){
 if(isNativeApp()||location.hostname!=='appdinheirofacil.netlify.app')return false;
 const params=new URLSearchParams(location.search);
 for(const [key,value] of new URLSearchParams(location.hash.replace(/^#/,'')).entries())if(!params.has(key))params.set(key,value);
 const hasSession=(params.has('access_token')&&params.has('refresh_token'))||params.has('code');
 const hasError=params.has('error')||params.has('error_description')||params.has('error_code');
 if(!hasSession&&!hasError)return false;
 if(/Android/i.test(navigator.userAgent)){
  try{
   const link=document.createElement('a');link.href=AUTH_DEEP_LINK+location.search+location.hash;link.style.display='none';
   document.body.appendChild(link);link.click();link.remove();
   await new Promise(resolve=>setTimeout(resolve,1400));
   if(document.visibilityState==='hidden')return true;
  }catch(error){console.warn('Não foi possível abrir o aplicativo automaticamente:',error)}
 }
 const completed=await completeAuthCallback(location.href);
 if(completed)history.replaceState({},document.title,location.pathname);
 return completed;
}
let authMode='login',currentAuthSession=null;
function announcementKey(kind){return userStorageKey('announcement_'+kind)||('df_announcement_'+kind)}
function getAnnouncementIds(kind){try{return JSON.parse(localStorage.getItem(announcementKey(kind))||'[]')}catch{return []}}
function saveAnnouncementIds(kind,ids){localStorage.setItem(announcementKey(kind),JSON.stringify([...new Set(ids)]))}
function getReadAnnouncements(){return getAnnouncementIds('read')}
function markAnnouncementRead(id){const ids=getReadAnnouncements();if(!ids.includes(id))ids.push(id);saveAnnouncementIds('read',ids)}
function dismissAnnouncement(id){const ids=getAnnouncementIds('dismissed');if(!ids.includes(id))ids.push(id);saveAnnouncementIds('dismissed',ids)}
async function loadAnnouncements(){
 const list=$('announcementList'),badge=$('announcementCount');
 try{
  const response=await fetch(ANNOUNCEMENTS_URL+'/rest/v1/app_announcements?select=id,title,message,type,download_url&active=eq.true&order=created_at.desc&limit=30',{
   headers:{apikey:ANNOUNCEMENTS_KEY,Authorization:'Bearer '+ANNOUNCEMENTS_KEY}
  });
  if(!response.ok)throw new Error('HTTP '+response.status);
  const items=await response.json();
  // Compara a versão instalada com o manifesto público atualizado junto do APK no site.
  if(isNativeApp())try{
   const releaseResponse=await fetch('https://andrino0.github.io/DinheiroFacil-site/version.json',{cache:'no-store'});
   if(releaseResponse.ok){
    const release=await releaseResponse.json(),latestVersion=String(release?.version||'').trim();
    if(isNewerVersion(latestVersion,APP_VERSION)){
     items.unshift({
      id:'app-update-'+latestVersion,
      title:'Atualização do Dinheiro Fácil',
      message:`A versão ${latestVersion} do Dinheiro Fácil já está disponível. Você está usando a versão ${APP_VERSION}. Toque no botão abaixo para baixar e atualizar o aplicativo.`,
      type:'update',
      download_url:'https://is.gd/baixarappfacil'
     });
    }
   }
  }catch(updateCheckError){console.warn('Não foi possível consultar a versão mais recente do Dinheiro Fácil:',updateCheckError)}
  const read=getReadAnnouncements(),dismissed=getAnnouncementIds('dismissed'),pending=items.filter(x=>!dismissed.includes(x.id)&&!read.includes(x.id)),unread=pending.length;
  badge.textContent=unread?unread+' novo(s)':'Nenhum aviso novo';
  const bell=$('announcementBell'),bellCount=$('announcementBellCount');
  if(bell&&bellCount){bellCount.textContent=unread>9?'9+':String(unread);bellCount.classList.toggle('hidden',unread===0);bell.classList.toggle('has-unread',unread>0);bell.setAttribute('aria-label',unread?`Avisos e notificações: ${unread} não lido(s)`:'Avisos e notificações');}
  if(!pending.length){list.innerHTML='<div class="empty">Nenhum aviso novo por enquanto.</div>';return}
  list.innerHTML=pending.map(x=>{const downloadUrl=isNativeApp()&&typeof x.download_url==='string'&&/^https:\/\//i.test(x.download_url)?x.download_url:'';return '<article class="budgetline"><div class="row between"><b>'+esc(x.title)+'</b><span class="pill">'+'Novo'+'</span></div><p style="white-space:pre-wrap;margin:8px 0;color:var(--muted)">'+esc(x.message)+'</p>'+(downloadUrl?'<div class="update-download-wrap" style="display:flex!important;width:100%!important;justify-content:center!important;align-items:center!important;text-align:center!important;margin:14px 0 14px!important;padding:2px 0!important"><a class="update-download-btn" style="display:inline-flex!important;float:none!important;width:auto!important;margin:0 auto!important;justify-content:center!important;align-items:center!important;gap:0!important;text-align:center!important" href="'+esc(downloadUrl)+'" target="_blank" rel="noopener" aria-label="Baixar aqui!!!">Baixar aqui!!!</a></div>':'')+'<div class="row" style="justify-content:flex-end"><div class="row"><button type="button" class="secondary small" data-read-announcement="'+esc(x.id)+'">'+'Marcar como lido'+'</button><button type="button" class="danger small" data-dismiss-announcement="'+esc(x.id)+'">Excluir</button></div></div></article>'}).join('');
 }catch(error){badge.textContent='Indisponível';list.innerHTML='<div class="empty">Não foi possível carregar os avisos agora. Tente novamente mais tarde.</div>'}
}
$('announcementList').addEventListener('click',e=>{
 const button=e.target.closest('button[data-read-announcement],button[data-dismiss-announcement]');
 if(!button)return;
 const readId=button.dataset.readAnnouncement,deleteId=button.dataset.dismissAnnouncement;
 button.disabled=true;
 if(readId){markAnnouncementRead(readId);loadAnnouncements();return}
 if(deleteId){dismissAnnouncement(deleteId);loadAnnouncements()}
});
$('clearAnnouncementsBtn').onclick=async()=>{
 if(!confirm('Deseja limpar todos os avisos desta conta? Isso não apaga os avisos dos outros usuários.'))return;
 const button=$('clearAnnouncementsBtn');button.disabled=true;
 try{
  const response=await fetch(ANNOUNCEMENTS_URL+'/rest/v1/app_announcements?select=id&active=eq.true&limit=30',{headers:{apikey:ANNOUNCEMENTS_KEY,Authorization:'Bearer '+ANNOUNCEMENTS_KEY}});
  if(!response.ok)throw new Error('Não foi possível consultar os avisos.');
  const items=await response.json();
  saveAnnouncementIds('dismissed',[...getAnnouncementIds('dismissed'),...items.map(x=>x.id)]);
 }catch(error){console.warn('Não foi possível limpar todos os avisos:',error)}
 finally{button.disabled=false;await loadAnnouncements()}
};
const TELEMETRY_URL='https://mubchnndtllytgdfmolz.supabase.co';
const TELEMETRY_KEY='sb_publishable_PdvGmLI4Eheiq5dBqsUM1w_5BB5nuGd';
const TELEMETRY_VERSION=APP_VERSION;
const TELEMETRY_CONSENT_KEY='df_telemetry_consent';
const TELEMETRY_INSTALL_KEY='df_telemetry_installation_id';
const TELEMETRY_LAST_EVENT_KEY='df_telemetry_last_event';
function updateTelemetrySettings(){
 const enabled=localStorage.getItem(TELEMETRY_CONSENT_KEY)==='yes';
 const status=$('telemetryStatus');
 if(status){status.textContent='';status.hidden=true;}
 $('telemetryToggle').textContent=enabled?'Desativar estatísticas anônimas':'Ativar estatísticas anônimas';
}
function closeTelemetryConsent(){ $('telemetryConsentModal').classList.add('hidden'); }
function getTelemetryInstallationId(){
 let id=localStorage.getItem(TELEMETRY_INSTALL_KEY);
 if(!id){
  id=crypto.randomUUID?crypto.randomUUID():'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g,function(c){const r=Math.random()*16|0;return (c==='x'?r:(r&3|8)).toString(16)});
  localStorage.setItem(TELEMETRY_INSTALL_KEY,id);
 }
 return id;
}
async function sendAnonymousTelemetry(){
 if(localStorage.getItem(TELEMETRY_CONSENT_KEY)!=='yes')return;
 const day=iso(new Date());
 if(localStorage.getItem(TELEMETRY_LAST_EVENT_KEY)===day)return;
 const nativePlatform=window.Capacitor?.getPlatform?.();
 const platform=nativePlatform==='android'?'android':nativePlatform==='ios'?'ios':nativePlatform==='web'||!nativePlatform?'web':'other';
 try{
  const response=await fetch(TELEMETRY_URL+'/rest/v1/app_install_events?on_conflict=installation_id,event_date',{
   method:'POST',
   headers:{
    apikey:TELEMETRY_KEY,
    Authorization:'Bearer '+TELEMETRY_KEY,
    'Content-Type':'application/json',
    Prefer:'resolution=ignore-duplicates,return=minimal'
   },
   body:JSON.stringify({
    installation_id:getTelemetryInstallationId(),
    platform,
    app_version:TELEMETRY_VERSION,
    event_date:day
   })
  });
  if(!response.ok){
   const detail=await response.text().catch(()=> '');
   console.warn('Falha ao registrar estatística anônima:',response.status,detail);
   const status=$('telemetryStatus');
   return;
  }  localStorage.setItem(TELEMETRY_LAST_EVENT_KEY,day);
  updateTelemetrySettings();
 }catch(error){
  console.warn('Falha de conexão ao registrar estatística anônima:',error);
 }
}
$('telemetryAccept').onclick=async()=>{
 localStorage.setItem(TELEMETRY_CONSENT_KEY,'yes');
 closeTelemetryConsent();updateTelemetrySettings();await sendAnonymousTelemetry();
};
$('telemetryDecline').onclick=()=>{
 localStorage.setItem(TELEMETRY_CONSENT_KEY,'no');
 closeTelemetryConsent();updateTelemetrySettings();
};
$('telemetryToggle').onclick=()=>{
 if(localStorage.getItem(TELEMETRY_CONSENT_KEY)==='yes'){
  if(confirm('Desativar o envio de estatísticas anônimas?')){localStorage.setItem(TELEMETRY_CONSENT_KEY,'no');updateTelemetrySettings()}
 }else{
  $('telemetryConsentModal').classList.remove('hidden');
 }
};


function setAuthMode(mode){
 authMode=mode;const signup=mode==='signup',recovery=mode==='recovery';
 $('authLoginTab').classList.toggle('active',!signup&&!recovery);$('authSignupTab').classList.toggle('active',signup);
 $('authTabs').classList.toggle('hidden',recovery);$('authNameWrap').classList.toggle('hidden',!signup);
 $('authEmailWrap').classList.toggle('hidden',recovery);$('authEmail').required=!recovery;$('authForgotBtn').classList.toggle('hidden',signup||recovery);
 $('authPasswordLabel').textContent=recovery?'Nova senha':'Senha';
 $('authPassword').placeholder=recovery?'Digite sua nova senha':'Mínimo de 8 caracteres';
 $('authPassword').autocomplete=signup||recovery?'new-password':'current-password';
 $('authConfirmPasswordWrap').classList.toggle('hidden',!signup);
 $('authConfirmPassword').required=signup;
 $('authConfirmPassword').value='';
 $('authPassword').value='';
 document.querySelectorAll('[data-toggle-password]').forEach(btn=>{const field=$(btn.dataset.togglePassword);if(field){field.type='password';btn.setAttribute('aria-pressed','false');btn.setAttribute('aria-label',btn.dataset.togglePassword==='authPassword'?'Mostrar senha':'Mostrar confirmação da senha');btn.textContent='◉'}});
 $('authSubmitBtn').textContent=signup?'Criar minha conta':recovery?'Salvar nova senha':'Entrar';
 $('authMessage').textContent='';$('authMessage').className='notice';
}
$('authLoginTab').onclick=()=>setAuthMode('login');$('authSignupTab').onclick=()=>setAuthMode('signup');
document.querySelectorAll('[data-toggle-password]').forEach(btn=>{
 btn.addEventListener('click',()=>{
  const field=$(btn.dataset.togglePassword);if(!field)return;
  const show=field.type==='password';field.type=show?'text':'password';
  btn.setAttribute('aria-pressed',String(show));
  btn.setAttribute('aria-label',show?'Ocultar senha':'Mostrar senha');
  btn.textContent=show?'◎':'◉';
 });});
$('authForgotBtn').onclick=async()=>{
 const email=$('authEmail').value.trim().toLowerCase();
 if(!email){$('authMessage').textContent='Informe seu e-mail para receber o link de recuperação.';return}
 const button=$('authForgotBtn');button.disabled=true;$('authMessage').textContent='Enviando link de recuperação...';
 try{
  const {error}=await authClient.auth.resetPasswordForEmail(email,{redirectTo:AUTH_REDIRECT_URL});if(error)throw error;
  $('authMessage').textContent='Se esse e-mail estiver cadastrado, enviaremos um link para criar uma nova senha. Confira também o spam.';$('authMessage').className='notice auth-success';
 }catch(error){$('authMessage').textContent=error?.message||'Não foi possível enviar o link agora.'}
 finally{button.disabled=false}
};
function showAuthGate(message=''){
 $('authGate').classList.remove('hidden');$('gate').classList.add('hidden');$('app').classList.add('hidden');
 if(message){$('authMessage').textContent=message;$('authMessage').className='notice auth-success'}
}
async function loadUserDataForAccount(){
 const user=currentAuthSession?.user;if(!user?.id)throw new Error('Não foi possível identificar a conta. Entre novamente.');
 activeDataUserId=user.id;
 const keys={transactions:userStorageKey('transactions'),budgets:userStorageKey('budgets'),planned:userStorageKey('planned'),pin:userStorageKey('pin_hash'),initialized:userStorageKey('data_initialized')};
 if(localStorage.getItem(keys.initialized)!=='1'){
  // Os dados antigos sem separação pertencem somente à conta principal confirmada.
  if(String(user.email||'').trim().toLowerCase()==='andrinobotelho@gmail.com'){
   const legacy={transactions:localStorage.getItem('df_transactions')??localStorage.getItem('md_transactions'),budgets:localStorage.getItem('df_budgets'),planned:localStorage.getItem('df_planned'),pin:localStorage.getItem('df_pin_hash')??localStorage.getItem('md_pin_hash')};
   for(const [name,value] of Object.entries(legacy)){const target=keys[name];if(value!==null&&localStorage.getItem(target)===null)localStorage.setItem(target,value)}
  }
  if(localStorage.getItem(keys.transactions)===null)localStorage.setItem(keys.transactions,'[]');
  if(localStorage.getItem(keys.budgets)===null)localStorage.setItem(keys.budgets,'{}');
  if(localStorage.getItem(keys.planned)===null)localStorage.setItem(keys.planned,'[]');
  localStorage.setItem(keys.initialized,'1');
 }
 try{data=JSON.parse(localStorage.getItem(keys.transactions)||'[]');if(!Array.isArray(data))data=[]}catch{data=[]}
 try{budgets=JSON.parse(localStorage.getItem(keys.budgets)||'{}');if(!budgets||typeof budgets!=='object'||Array.isArray(budgets))budgets={}}catch{budgets={}}
 try{planned=JSON.parse(localStorage.getItem(keys.planned)||'[]');if(!Array.isArray(planned))planned=[]}catch{planned=[]}
 pinHash=localStorage.getItem(keys.pin);
}
async function continueAfterAuth(){
 await loadUserDataForAccount();
 await loadAnnouncements();
 $('authGate').classList.add('hidden');$('accountEmail').textContent=currentAuthSession?.user?.email||'';gate(!pinHash);
 if(oneSignalReady&&currentAuthSession?.user?.id){
  OneSignal.login(currentAuthSession.user.id)
   .then(()=>OneSignal.User.addTag('app_version',APP_VERSION))
   .catch(error=>console.warn('Não foi possível vincular a conta/versão às notificações:',error));
 }
}
$('authForm').onsubmit=async e=>{
 e.preventDefault();const email=$('authEmail').value.trim().toLowerCase(),password=$('authPassword').value;
 const button=$('authSubmitBtn');button.disabled=true;$('authMessage').textContent='Aguarde...';$('authMessage').className='notice';
 try{
  if(authMode==='recovery'){
   if(password.length<8){$('authMessage').textContent='A nova senha precisa ter pelo menos 8 caracteres.';return}
   const {error}=await authClient.auth.updateUser({password});if(error)throw error;
   await authClient.auth.signOut();currentAuthSession=null;$('authPassword').value='';setAuthMode('login');
   $('authMessage').textContent='Senha alterada com sucesso! Agora entre com a nova senha.';$('authMessage').className='notice auth-success';
  }else if(authMode==='signup'){
   const fullName=$('authName').value.trim();if(!fullName){$('authMessage').textContent='Informe seu nome.';return}
   if(password!==$('authConfirmPassword').value){$('authMessage').textContent='As senhas não coincidem. Confira a confirmação.';return}
   if(password.length<8){$('authMessage').textContent='A senha precisa ter pelo menos 8 caracteres.';return}
   const {data,error}=await authClient.auth.signUp({email,password,options:{data:{full_name:fullName},emailRedirectTo:AUTH_REDIRECT_URL}});
   if(error)throw error;
   if(data.user?.email_confirmed_at){$('authMessage').textContent='E-mail já confirmado. Agora entre com sua conta.';$('authMessage').className='notice auth-success';setAuthMode('login');}
   else{if(data.session)await authClient.auth.signOut();currentAuthSession=null;$('authMessage').textContent='Cadastro criado! Enviamos um link para seu e-mail. Confirme-o antes de entrar. Se não chegar, confira o spam.';$('authMessage').className='notice auth-success'}
  }else{
   const {data,error}=await authClient.auth.signInWithPassword({email,password});if(error)throw error;
   if(!data.user?.email_confirmed_at){await authClient.auth.signOut();currentAuthSession=null;throw new Error('Confirme seu e-mail pelo link enviado antes de entrar.')}
   currentAuthSession=data.session;await continueAfterAuth();
  }
 }catch(error){$('authMessage').textContent=error?.message||'Não foi possível concluir. Confira os dados e tente novamente.'}
 finally{button.disabled=false}
};
$('authLogoutBtn').onclick=async()=>{
 if(!confirm('Deseja sair da sua conta? Seus dados continuarão salvos separadamente nesta conta neste aparelho.'))return;
 const {error}=await authClient.auth.signOut();if(error){alert('Não foi possível sair agora. Tente novamente.');return}
 if(oneSignalReady){try{await OneSignal.logout()}catch(pushError){console.warn('Não foi possível desvincular a conta das notificações:',pushError)}}
 currentAuthSession=null;activeDataUserId=null;data=[];budgets={};planned=[];pinHash=null;$('adminPanel').classList.add('hidden');showAuthGate('Você saiu da sua conta.');
};
async function loadAdminPanel(){
 if(!currentAuthSession)return;
 try{
  const {data:isAdmin,error:adminError}=await authClient.rpc('current_user_is_admin');if(adminError)throw adminError;
  if(!isAdmin){$('adminPanel').classList.add('hidden');return}
  $('adminPanel').classList.remove('hidden');$('adminUsers').innerHTML='<div class="empty">Carregando usuários...</div>';
  const {data:users,error}=await authClient.from('user_profiles').select('id,full_name,email,email_verified,created_at').order('created_at',{ascending:false});
  if(error)throw error;$('adminCount').textContent=users.length+' usuário(s)';
  $('adminUsers').innerHTML=users.length?users.map(u=>'<div class="admin-user"><div class="row between"><b>'+esc(u.full_name||'Sem nome')+'</b><span class="pill">'+(u.email_verified?'E-mail confirmado':'Pendente')+'</span></div><div class="notice">'+esc(u.email||'')+'</div><div class="notice">Cadastro: '+(u.created_at?new Date(u.created_at).toLocaleDateString('pt-BR'):'—')+'</div></div>').join(''):'<div class="empty">Nenhum usuário cadastrado ainda.</div>';
 }catch(error){$('adminPanel').classList.add('hidden');console.warn('Painel administrativo indisponível:',error)}
}

function gate(setup=false){$('gate').classList.remove('hidden');$('app').classList.add('hidden');$('gateTitle').textContent=setup?'Criar seu PIN':'Digite seu PIN';$('gateSub').textContent=setup?'Escolha um PIN de 4 a 8 números.':'Acesso protegido';$('confirmWrap').classList.toggle('hidden',!setup);$('pin').value='';$('confirmPin').value='';$('pinError').textContent='';$('pin').focus()}
$('pinForm').onsubmit=async e=>{e.preventDefault();const p=$('pin').value;if(pinHash){if(await hash(p)!==pinHash){$('pinError').textContent='PIN incorreto. Tente novamente.';return}}else{if(p!==$('confirmPin').value){$('pinError').textContent='Os PINs não coincidem.';return}pinHash=await hash(p);const key=userStorageKey('pin_hash');if(key)localStorage.setItem(key,pinHash)}$('gate').classList.add('hidden');$('app').classList.remove('hidden');render();updateTelemetrySettings();$('accountEmail').textContent=currentAuthSession?.user?.email||'';loadAdminPanel();if(localStorage.getItem(TELEMETRY_CONSENT_KEY)===null)$('telemetryConsentModal').classList.remove('hidden');else sendAnonymousTelemetry()};
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')sendAnonymousTelemetry()});window.addEventListener('online',()=>sendAnonymousTelemetry());
$('lockBtn').onclick=()=>gate(false);
loadAnnouncements();$('announcementBell').onclick=()=>{if(!$('app').classList.contains('hidden'))navigatePage('notices')};setInterval(()=>{if(document.visibilityState==='visible')loadAnnouncements()},60000);$('pinBtn').onclick=()=>{if(confirm('Para alterar o PIN, será necessário configurar um novo PIN. Deseja continuar?')){const key=userStorageKey('pin_hash');if(key)localStorage.removeItem(key);pinHash=null;gate(true)}};
setKind('Despesa');fillBudgetCategories();fillPlannedCategories();
async function initializeAuth(){await setupNativeAuthLinks();if(!isNativeApp())await handleWebAuthCallback();const {data,error}=await authClient.auth.getSession();if(error){showAuthGate('Não foi possível validar sua sessão. Entre novamente.');return}currentAuthSession=data.session;if(currentAuthSession)await continueAfterAuth();else showAuthGate()}
initializeAuth();
// Confirma ao Capgo que o app iniciou corretamente. Isso deve acontecer no boot,
// sem depender de o usuário abrir as configurações de notificações.
if(window.Capacitor?.isNativePlatform?.()){
 CapacitorUpdater.notifyAppReady().catch(error=>console.warn('Capgo: não foi possível confirmar a inicialização do app:',error));
}
if('serviceWorker'in navigator && location.protocol.startsWith('http'))navigator.serviceWorker.register('./sw.js').catch(()=>{});
// Lembretes locais diários: independentes das notificações push do OneSignal.
const DAILY_REMINDER_KEY='df_daily_reminders_enabled';
const DAILY_REMINDER_OPTIONS=[
 {key:'df_daily_reminder_901',id:901,label:'09h',hour:9},
 {key:'df_daily_reminder_902',id:902,label:'15h',hour:15},
 {key:'df_daily_reminder_903',id:903,label:'20h',hour:20}
];
const DAILY_REMINDER_IDS=DAILY_REMINDER_OPTIONS.map(item=>item.id);
function isDailyReminderEnabled(item){
 const saved=localStorage.getItem(item.key);
 if(saved!==null)return saved==='yes';
 return localStorage.getItem(DAILY_REMINDER_KEY)==='yes';
}
function selectedDailyReminders(){return DAILY_REMINDER_OPTIONS.filter(isDailyReminderEnabled)}
async function scheduleDailyReminders(){
 if(!window.Capacitor?.isNativePlatform?.())throw new Error('Os lembretes agendados estão disponíveis no aplicativo Android.');
 let permission=await LocalNotifications.checkPermissions();
 if(permission.display!=='granted')permission=await LocalNotifications.requestPermissions();
 if(permission.display!=='granted')throw new Error('Permissão de notificações não concedida. Ative as notificações nas configurações do Android.');
 await LocalNotifications.createChannel({id:'df-daily-reminders',name:'Lembretes do Dinheiro Fácil',description:'Lembretes para registrar despesas e receitas',importance:4});
 await LocalNotifications.cancel({notifications:DAILY_REMINDER_IDS.map(id=>({id}))});
 const body='Não esqueça de colocar suas despesas e receitas no APP do Dinheiro Fácil!!!';
 const notifications=selectedDailyReminders().map(item=>({id:item.id,title:'Dinheiro Fácil Help',body,schedule:{on:{hour:item.hour,minute:0},allowWhileIdle:true},channelId:'df-daily-reminders'}));
 if(notifications.length)await LocalNotifications.schedule({notifications});
 if(notifications.length)localStorage.setItem(DAILY_REMINDER_KEY,'yes');
 else localStorage.removeItem(DAILY_REMINDER_KEY);
}
async function updateDailyReminderSettings(){
 const status=$('reminderStatus');
 if(!status)return;
 const checks=DAILY_REMINDER_OPTIONS.map(item=>$(item.key));
 if(!window.Capacitor?.isNativePlatform?.()){
  status.textContent='Os lembretes agendados estão disponíveis no aplicativo Android.';
  checks.forEach(input=>{if(input)input.disabled=true});return;
 }
 try{
  const permission=await LocalNotifications.checkPermissions();
  const selected=selectedDailyReminders();
  status.textContent=selected.length&&permission.display==='granted'
   ?'Lembretes ativados: '+selected.map(item=>item.label).join(', ')+'.'
   :'Nenhum lembrete ativo neste aparelho.';
  checks.forEach(input=>{if(input)input.disabled=false});
 }catch(error){
  status.textContent='Não foi possível consultar os lembretes agora.';
  checks.forEach(input=>{if(input)input.disabled=false});
 }
}
async function changeDailyReminder(item,enabled){
 localStorage.setItem(item.key,enabled?'yes':'no');
 const input=$(item.key);if(input)input.disabled=true;
 try{
  if(!window.Capacitor?.isNativePlatform?.())throw new Error('Os lembretes funcionam no aplicativo Android.');
  if(selectedDailyReminders().length)await scheduleDailyReminders();
  else{
   await LocalNotifications.cancel({notifications:DAILY_REMINDER_IDS.map(id=>({id}))});
   localStorage.removeItem(DAILY_REMINDER_KEY);
  }
 }catch(error){
  localStorage.setItem(item.key,enabled?'no':'yes');
  alert(error?.message||'Não foi possível alterar este lembrete. Confira a permissão de notificações do Dinheiro Fácil nas configurações do Android.');
 }finally{
  if(input)input.checked=isDailyReminderEnabled(item);
  await updateDailyReminderSettings();
 }
}
DAILY_REMINDER_OPTIONS.forEach(item=>{
 const input=$(item.key);
 if(input){
  input.checked=isDailyReminderEnabled(item);
  input.addEventListener('change',()=>changeDailyReminder(item,input.checked));
 }
});
if(window.Capacitor?.isNativePlatform?.()&&selectedDailyReminders().length){
 scheduleDailyReminders().catch(error=>console.warn('Não foi possível restaurar os lembretes diários:',error));
}
updateDailyReminderSettings();

// OneSignal: inicialização e consentimento explícito para notificações push.
const ONESIGNAL_APP_ID='3627a486-9aed-4080-a1d6-e42894a886b8';
const ONESIGNAL_CONSENT_KEY='df_onesignal_privacy_consent';
let oneSignalReady=false;
async function initOneSignal(){
 if(!window.Capacitor?.isNativePlatform?.())return;
 try{
  OneSignal.setConsentRequired(true);
  const consentGiven=localStorage.getItem(ONESIGNAL_CONSENT_KEY)==='yes';
  if(consentGiven)OneSignal.setConsentGiven(true);
  await OneSignal.initialize(ONESIGNAL_APP_ID);
  oneSignalReady=true;
  if(consentGiven&&currentAuthSession?.user?.id){
   try{
    await OneSignal.login(currentAuthSession.user.id);
    await OneSignal.User.addTag('app_version',APP_VERSION);
   }catch(identityError){
    console.warn('Não foi possível atualizar a conta/versão no OneSignal:',identityError);
   }
  }
  OneSignal.User.pushSubscription.addEventListener('change',()=>updatePushSettings());
  await updatePushSettings();
 }catch(error){console.warn('OneSignal não inicializado:',error)}
}
async function updatePushSettings(){
 const status=$('pushStatus'),btn=$('pushToggle');
 if(!status||!btn)return;
 if(!window.Capacitor?.isNativePlatform?.()){
  status.textContent='Notificações push estão disponíveis na versão Android do aplicativo.';
  btn.textContent='Disponível no aplicativo Android';btn.disabled=true;return;
 }
 if(!oneSignalReady){status.textContent='Preparando notificações...';btn.textContent='Aguarde...';btn.disabled=true;return;}
 try{
  const opted=await OneSignal.User.pushSubscription.getOptedInAsync();
  const subscriptionId=opted?await OneSignal.User.pushSubscription.getIdAsync():null;
  status.textContent=opted
   ?(subscriptionId?'Notificações ativadas e aparelho registrado.':'Permissão ativada; aguardando registro do aparelho.')
   :'Notificações desativadas neste aparelho.';
  btn.textContent=opted?'Desativar notificações':'Ativar notificações';btn.disabled=false;
 }catch(error){status.textContent='Não foi possível consultar as notificações agora.';btn.disabled=false;btn.textContent='Tentar novamente';}
}
$('pushToggle').onclick=async()=>{
 const btn=$('pushToggle');btn.disabled=true;
 try{
  if(!oneSignalReady)await initOneSignal();
  if(!oneSignalReady)throw new Error('SDK indisponível');
  const opted=await OneSignal.User.pushSubscription.getOptedInAsync();
  if(opted){
   await OneSignal.User.pushSubscription.optOut();
  }else{
   localStorage.setItem(ONESIGNAL_CONSENT_KEY,'yes');
   OneSignal.setConsentGiven(true);
   if(currentAuthSession?.user?.id){
    await OneSignal.login(currentAuthSession.user.id);
    await OneSignal.User.addTag('app_version',APP_VERSION);
   }
   const granted=await OneSignal.Notifications.requestPermission(true);
   if(granted)await OneSignal.User.pushSubscription.optIn();
  }
  await updatePushSettings();
 }catch(error){alert('Não foi possível alterar as notificações. Confira a permissão do aplicativo nas configurações do Android.');await updatePushSettings();}
 finally{btn.disabled=false;}
};
initOneSignal();

/* Navegação entre as sete áreas do aplicativo. */
const bottomNavButtons=Array.from(document.querySelectorAll('[data-nav-page]'));
function navigatePage(page){
 const validPages=['home','transactions','forecasts','reports','more','pix','notices'];
 if(!validPages.includes(page))return;
 document.querySelectorAll('[data-page]').forEach(section=>section.classList.toggle('page-view-hidden',section.dataset.page!==page));
 bottomNavButtons.forEach(button=>{
  const active=button.dataset.navPage===page;
  button.classList.toggle('active',active);
  if(active)button.setAttribute('aria-current','page');
  else button.removeAttribute('aria-current');
 });
 window.scrollTo({top:0,behavior:'instant'});
}
bottomNavButtons.forEach(button=>button.addEventListener('click',()=>navigatePage(button.dataset.navPage)));
navigatePage('home');
