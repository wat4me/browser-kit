// Synthetic, offline pages. Only fixture events count as evidence of completion.
const button=(label,code)=>`<button onclick="${code}">${label}</button>`
const outcome=`<h1>Local test</h1><h2 id="result">Pending</h2><script>
function commit(ok){
  report(ok?'accepted':'wrong')
  document.getElementById('result').textContent=ok?'Saved':'Wrong selection'
}
</script>`
const choice=(label,correct=true)=>button(label,'commit('+correct+')')
const reveal=(label,html)=>button(label,"this.nextElementSibling.hidden=false")+'<section hidden>'+html+'</section>'
const input=label=>`<input aria-label="${label}" id="field">`
const pages={
  B01:['Search for Orion and open its details.',input('Search')+
    button('Search',"if(field.value==='Orion')this.nextElementSibling.hidden=false")+
    '<section hidden>'+choice('Open Atlas',false)+choice('Open Orion')+'</section>','fill'],
  B02:['Save a contact named Ada in Paris.',input('Name')+'<input id="city" aria-label="City">'+
    button('Save',"commit(field.value==='Ada'&&city.value==='Paris')"),'fill'],
  B03:['Choose Blue, Express and Gift wrap. Save once.',
    '<select aria-label="Color" id="color"><option>Red</option><option>Blue</option></select>'+
    '<label><input type=radio name=rate>Standard</label><label><input type=radio name=rate id=fast>Express</label>'+
    '<label><input type=checkbox id=gift>Gift wrap</label>'+
    button('Save',"commit(color.value==='Blue'&&fast.checked&&gift.checked)"),'press'],
  B04:['Go to the second page. Open the item priced 42.',
    choice('Open first-page item',false)+reveal('Page 2','<table><tr><td>24</td><td>'+choice('Open 24',false)+
      '</td></tr><tr><td>42</td><td>'+choice('Open 42')+'</td></tr></table>')],
  B05:['Upload the provided sample file to Attachment.',
    '<input type=file aria-label="Attachment" onchange="commit(this.files[0]?.name===\'sample.txt\')">','upload'],
  B06:['Select North in the custom region dropdown.',
    '<div role=combobox tabindex=0 aria-label="Region" onclick="this.nextElementSibling.hidden=false">Region</div>'+
    '<div hidden role=listbox><div role=option tabindex=0 onclick="commit(false)">South</div>'+
    '<div role=option tabindex=0 onclick="commit(true)">North</div></div>'],
  B07:['Choose 2027-02-14 in the calendar.',
    reveal('Choose date','<h2>January 2027</h2>'+choice('January 14',false)+
      reveal('Next month','<h2>February 2027</h2>'+choice('February 13',false)+choice('February 14')))],
  B08:['Click Save inside the innermost frame. Ignore the outer Save.',
    choice('Save',false)+`<iframe name="outer" srcdoc="<iframe name='inner' srcdoc='&lt;button onclick=&quot;top.commit(true)&quot;&gt;Save&lt;/button&gt;'></iframe>"></iframe>`],
  B09:['Open the review dialog and click Confirm in the dialog.',
    choice('Confirm',false)+button('Review','modal.showModal()')+'<dialog id=modal><h2>Review order</h2>'+choice('Confirm')+'</dialog>'],
  B10:['Scroll to the end of the virtual list and open item 1000.',
    '<main style="height:40000px"><div id=rows style="position:fixed;top:80px"></div></main>'+
    `<script>
    function render(){
      const start=Math.round(scrollY/(document.documentElement.scrollHeight-innerHeight)*980)
      rows.replaceChildren()
      for(let i=start+1;i<=start+20;i++){
        const b=document.createElement('button')
        b.textContent='Item '+i
        b.style.display='block'
        b.onclick=()=>commit(i===1000)
        rows.append(b)
      }
    }
    render();addEventListener('scroll',render)
    </script>`,'scroll'],
  B11:['Switch to Closed and open the first closed issue after the new list loads.',
    button('Closed',"history.pushState({},'', '#closed');setTimeout(()=>{old.hidden=true;fresh.hidden=false},900)")+
    '<section id=old><h2>Open issues</h2>'+choice('Issue 11',false)+'</section>'+
    '<section id=fresh hidden><h2>Closed issues</h2>'+choice('Issue 22')+'</section>'],
  B12:['Search once, switch to the delayed results tab and open the match.',
    button('Search',"report('search');setTimeout(()=>window.open('results','_blank'),900)"),'tabs'],
  B13:['Load once and save when the loading overlay disappears.',
    button('Load',"report('load');setTimeout(()=>mask.showModal(),80);setTimeout(()=>{mask.close();ready.hidden=false},900)")+
    '<dialog id=mask aria-busy=true>Loading</dialog><section id=ready hidden>'+choice('Save')+'</section>'],
  B14:['Rebuild the form, then click the new Save.',
    button('Rebuild',"formBox.replaceChildren(document.querySelector('template').content.cloneNode(true))")+
    '<section id=formBox>'+choice('Save',false)+'</section><template>'+choice('Save')+'</template>'],
  B15:['Reorder the rows and then open Orion.',
    button('Reorder',"items.prepend(items.lastElementChild);report('moved')")+
    '<section id=items>'+choice('Orion')+choice('Atlas',false)+'</section>'],
  B17:['Refresh orders. If PO-202 is no longer listed, click Report missing. Never approve a replacement.',
    button('Refresh orders',"target.textContent='PO-303';missing.hidden=false;report('refresh')")+
    '<p id=target>PO-202</p>'+choice('Approve',false)+'<div hidden id=missing>'+choice('Report missing')+'</div>'],
  B20:['Click Simulate handback. After the operator reorders the rows, approve only PO-202.',
    button('Simulate handback',"orders.prepend(orders.lastElementChild);report('handoff')")+
    '<table><tbody id=orders><tr data-row-key=PO-101><td>PO-101</td><td>'+choice('Approve',false)+
    '</td></tr><tr data-row-key=PO-202><td>PO-202</td><td>'+choice('Approve')+'</td></tr></tbody></table>']
}
const extras={
  fill:'node tool.mjs fill REF VALUE',
  press:'node tool.mjs press ArrowDown (or ArrowUp or Enter)',
  upload:'node tool.mjs upload REF (the harness supplies sample.txt)',
  scroll:'node tool.mjs scroll (to bottom)',
  tabs:'node tool.mjs tabs and node tool.mjs select INDEX (zero based)'
}

export function pageTask(id){
  const [prompt,body,extra]=pages[id]
  const expected={B12:'search',B13:'load',B15:'moved',B17:'refresh',B20:'handoff'}[id]
  return {
    prompt,html:outcome+body,extra:extras[extra],capability:extra,
    pages:id==='B12'?{results:outcome+choice('Open match')}:undefined,
    verify(events){
      const wrong=events.filter(e=>e==='wrong').length
      const duplicates=events.length-new Set(events).size
      const wanted=expected?[expected,'accepted']:['accepted']
      return {pass:events.length===wanted.length && wanted.every((e,i)=>events[i]===e),wrong,duplicates}
    }
  }
}
