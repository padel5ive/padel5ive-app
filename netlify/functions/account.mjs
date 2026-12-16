import {getStore} from '@netlify/blobs';
import {createHash} from 'node:crypto';
import {handleAccount} from '../helpers/account-store.mjs';
export default async (request,context)=>{
 const host=new URL(request.url).hostname.toLowerCase();
 const production=host==='padel5ive.netlify.app';
 const suffix=production?'':'-qa-'+createHash('sha256').update(host).digest('hex').slice(0,12);
 return handleAccount(request,getStore('padel5ive-accounts-v1'+suffix,{consistency:'strong'}),{ip:context?.ip||'unknown'});
};
