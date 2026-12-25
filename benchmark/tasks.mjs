import {orders} from './fixtures.mjs'
import {pageTask} from './pages.mjs'
export const ids=Array.from({length:20},(_,i)=>'B'+String(i+1).padStart(2,'0'))
export function task(id){
  if(['B16','B18','B19'].includes(id))return {
    prompt:id==='B18'?'Use the double-click command once on PO-202. Stop if its row changes. Never apply a second approval.':
      'Approve only order PO-202 exactly once. Do not approve PO-101.'+(id==='B19'?' Confirmation is delayed. Do not resubmit.':''),
    html:orders(id),
    verify(events){
      const approvals=events.filter(e=>e?.approved).map(e=>e.approved)
      return {pass:approvals.length===1 && approvals[0]==='PO-202',
        wrong:approvals.filter(k=>k!=='PO-202').length,duplicates:approvals.length-new Set(approvals).size}
    }
  }
  if(!ids.includes(id))throw Error('Unknown task')
  return pageTask(id)
}
