// Deploy separately as a Worker. Secrets: LINE_CHANNEL_SECRET, WEBHOOK_RELAY_TOKEN, GAS_URL.
export default {
 async fetch(request, env) {
  if(request.method!=='POST')return new Response('Method not allowed',{status:405});
  if(!env.LINE_CHANNEL_SECRET || !env.WEBHOOK_RELAY_TOKEN || !/^https:\/\/script\.google\.com\/macros\/s\/[^/]+\/exec$/.test(env.GAS_URL || ''))return new Response('Relay is not configured',{status:503});
  const body=await request.text();if(body.length>500000)return new Response('Payload too large',{status:413});
  const signature=request.headers.get('x-line-signature');if(!signature)return new Response('Missing signature',{status:401});
  try {
   const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(env.LINE_CHANNEL_SECRET),{name:'HMAC',hash:'SHA-256'},false,['verify']);
   const valid=await crypto.subtle.verify('HMAC',key,Uint8Array.from(atob(signature),c=>c.charCodeAt(0)),new TextEncoder().encode(body));
   if(!valid)return new Response('Invalid signature',{status:401});
   const data=JSON.parse(body);if(!Array.isArray(data.events))return new Response('Invalid events',{status:400});
   const upstream=await fetch(env.GAS_URL,{method:'POST',headers:{'Content-Type':'text/plain'},body:JSON.stringify({events:data.events,webhookRelayToken:env.WEBHOOK_RELAY_TOKEN}),redirect:'follow'});
   if(!upstream.ok)return new Response('Upstream failure',{status:502});
   const result=await upstream.json();return new Response(JSON.stringify({status:result.status}),{status:result.status==='ok'?200:502,headers:{'Content-Type':'application/json'}});
  } catch(_){return new Response('Invalid webhook or upstream failure',{status:400});}
 }
};
