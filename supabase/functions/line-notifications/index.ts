import {createClient} from 'https://esm.sh/@supabase/supabase-js@2.117.3';
import {createHandler} from './core.mjs';
const url=Deno.env.get('SUPABASE_URL')!;
const service=createClient(url,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false}});
Deno.serve(createHandler({service,caller:async(authorization:string)=>{
 const user=createClient(url,Deno.env.get('SUPABASE_ANON_KEY')!,{global:{headers:{Authorization:authorization}},auth:{persistSession:false}});
 const {data,error}=await user.auth.getUser();
 return error||!data.user?null:user;
}}));
