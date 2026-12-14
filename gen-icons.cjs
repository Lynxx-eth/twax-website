const j=require('@iconify-json/line-md/icons.json');
const pick=['twitter-x','telegram','discord','github-loop','document-list','document-code','download-loop','arrow-right','arrow-up','arrow-left','arrow-down','chevron-down','menu-to-close-transition','close-to-menu-transition','check-all','confirm','confirm-circle','alert-circle','alert-loop','security','account','account-add','person-add','cog-loop','compass-loop','speedometer-loop','gauge-loop','external-link','star-pulsating-loop','lightbulb','heart','heart-filled','thumbs-up','loading-loop','calendar','clipboard-check','computer','cellphone','grid-3','cloud-alt-braces-loop','hash','monitor','question-circle','email','bell-alert-loop','briefcase','filter','image','play','link','map-marker-alt-loop','text-box-multiple','folder','plus','minus','close','watch-loop','construction','water','rotate-90','arrows-horizontal','iconify2','paint-drop-half-filled','beer-alt-loop'];
const out={};for(const p of pick){if(!j.icons[p]){console.error('missing',p);continue}out[p]=j.icons[p].body}
// custom icons in the same line style (stroke draw-on animation)
const draw=(d,len=60,dur=0.6,delay=0)=>`<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" stroke-dasharray="${len}" stroke-dashoffset="${len}" d="${d}"><animate fill="freeze" attributeName="stroke-dashoffset" begin="${delay}s" dur="${dur}s" values="${len};0"/></path>`;
out['x-flame']=draw('M12 21c-3.9 0-7-2.8-7-6.6 0-3.3 2.4-5.4 3.6-7.6.9 1.4 1.6 2.4 2.9 3C11.9 6.9 12.8 4.6 12.5 2c3.6 2.4 6.5 6.6 6.5 11.6C19 18 16 21 12 21z',64,.7)+draw('M12 21c-1.7 0-3-1.3-3-3 0-1.9 1.6-3 2.3-4.6 1.4 1 3.7 2.6 3.7 4.6 0 1.7-1.3 3-3 3z',22,.4,.6);
out['x-lock']=draw('M6 11h12v9H6z',42,.5)+draw('M8.5 11V8a3.5 3.5 0 0 1 7 0v3',22,.4,.45)+draw('M12 15v2',4,.2,.8);
out['x-coin']=draw('M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z',58,.6)+draw('M12 7v10M9.5 9.5l5 5M14.5 9.5l-5 5',30,.4,.55);
out['x-chart']=draw('M4 20h16',16,.3)+draw('M7 16v-4M12 16V8M17 16v-7',20,.4,.3)+draw('M5 10l5-4 4 3 5-5',22,.5,.6);
out['x-layers']=draw('M12 3l9 5-9 5-9-5z',40,.5)+draw('M3 13l9 5 9-5',24,.4,.45)+draw('M3 17.5l9 4.5 9-4.5',24,.4,.75);
out['x-basket']=draw('M3 9h18l-2 11H5z',52,.6)+draw('M8 9l4-6 4 6',16,.35,.55)+draw('M9.5 13v4M14.5 13v4',10,.25,.85);
out['x-vote']=draw('M4 13h16v8H4z',40,.5)+draw('M8 13V4h8v9',28,.45,.4)+draw('M10 8.5l1.6 1.6 3-3.2',9,.3,.85);
out['x-burn']=out['x-flame'];
out['x-route']=draw('M6 19a2 2 0 1 0 0-4a2 2 0 1 0 0 4zM18 9a2 2 0 1 0 0-4a2 2 0 1 0 0 4z',26,.4)+draw('M8 17h6.5a3.5 3.5 0 0 0 0-7h-5a3.5 3.5 0 0 1 0-7H16',42,.6,.35);
out['x-terminal']=draw('M3 5h18v14H3z',64,.5)+draw('M7 10l3 2-3 2M12 15h5',14,.35,.5);
out['x-globe']=draw('M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z',58,.6)+draw('M3 12h18M12 3c3 3.2 3 14.8 0 18M12 3c-3 3.2-3 14.8 0 18',70,.7,.4);
out['x-cube']=draw('M12 3l8 4.5v9L12 21l-8-4.5v-9z',52,.6)+draw('M4 7.5l8 4.5 8-4.5M12 12v9',30,.45,.55);
out['x-rocket']=draw('M12 15l-3-3c1.6-4.6 4.6-7.6 10-9-1.4 5.4-4.4 8.4-9 10z',46,.6)+draw('M9 12H5l2-3h4M12 15v4l3-2v-4',24,.4,.55);
out['x-split']=draw('M12 3v18',18,.3)+draw('M4 7h5M4 12h5M4 17h5M15 7h5M15 12h5M15 17h5',40,.5,.3);
out['x-percent']=draw('M19 5L5 19',20,.3)+draw('M7 5a2 2 0 1 0 0 4a2 2 0 1 0 0-4zM17 15a2 2 0 1 0 0 4a2 2 0 1 0 0-4z',26,.4,.3);
require('fs').writeFileSync('site/assets/js/icons.js','export const ICONS='+JSON.stringify(out)+';\n');
console.log(Object.keys(out).length);
