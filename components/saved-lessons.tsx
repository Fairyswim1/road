"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Script from "next/script";
import { Button } from "@/components/ui/button";
import type { Game } from "@/lib/game";

type Lesson = Pick<Game,"id"|"title"|"phase"|"competition"> & {hidden:boolean; participants:number; targets:number};
type Account = {clientId?:string; email?:string; lessons?:Lesson[]};
type Google = {accounts:{id:{
  initialize(options:{client_id:string;callback:(result:{credential:string})=>void;auto_select:boolean}):void;
  renderButton(node:HTMLElement,options:Record<string,string>):void;
  disableAutoSelect():void;
}}};
function identity() { return (window as Window & {google?:Google}).google?.accounts.id; }
const phase = {setup:"수업 준비",search:"카드 수색",solve:"수식 완성",ended:"수업 완료"};

async function request(body?:object){
  const res=await fetch("/api/teacher",body?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{cache:"no-store"});
  const data=await res.json();
  if(!res.ok) throw Error(data.error||"다시 시도해주세요.");
  return data;
}
export function SavedLessons({onClone,onLogin}:{
  onClone:(game:Game,session:{id:string;token:string})=>void;
  onLogin:(loggedIn:boolean)=>void;
}) {
  const [account,setAccount]=useState<Account>({});
  const [error,setError]=useState(""),[busy,setBusy]=useState(false);
  const [ready,setReady]=useState(false),[hidden,setHidden]=useState(false);
  const button=useRef<HTMLDivElement>(null);
  const load=useCallback(async()=>{
    try {
      const info:Account=await request();
      setAccount(info);onLogin(!!info.email);setError("");
    }catch(e){setError((e as Error).message);}
  },[onLogin]);
  useEffect(()=>{
    void load();
    window.addEventListener("lessons-updated",load);
    window.addEventListener("focus",load);
    return ()=>{
      window.removeEventListener("lessons-updated",load);
      window.removeEventListener("focus",load);
    };
  },[load]);
  const perform=useCallback(async(job:()=>Promise<void>)=>{
    setError("");setBusy(true);
    try { await job(); await load(); }
    catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  },[load]);
  useEffect(()=>{
    const google=identity();
    if(!ready || !google || !button.current || !account.clientId)return;
    google.initialize({client_id:account.clientId,auto_select:false,callback:({credential})=>{
      void perform(()=>request({action:"login",credential}));
    }});
    google.renderButton(button.current,{theme:"outline",size:"large",locale:"ko",text:"signin_with"});
  },[ready,account.clientId,perform]);

  const lessons=account.lessons?.filter(l=>l.hidden===hidden)??[];
  return <section id="my-lessons" className="panel teacher-account">
    <div className="section-title"><h2>{account.email?"내 수업 목록":"교사 로그인"}</h2>
      {account.email&&<Button disabled={busy} variant="outline" onClick={()=>void perform(async()=>{
        await request({action:"logout"});identity()?.disableAutoSelect();setHidden(false);
      })}>로그아웃</Button>}</div>
    {error&&<p role="alert" className="notice">{error} <button onClick={()=>void load()}>다시 확인</button></p>}
    {!account.email?<><p>Google 계정으로 로그인하면 다른 기기에서도 수업을 이어갈 수 있어요. 학생은 선생님이 보낸 참여 링크로 바로 입장하세요.</p>
      {account.clientId&&<><Script src="https://accounts.google.com/gsi/client" onReady={()=>setReady(true)} onError={()=>setError("Google 로그인 버튼을 불러오지 못했습니다.")}/><div ref={button}/></>}
    </>:<>
      <p>{account.email}</p>
      <div className="button-row"><a href="#new-lesson" className="ar-entry">새 수업 만들기</a>
        <Button variant="outline" disabled={busy} onClick={()=>setHidden(!hidden)}>{hidden?"내 수업 보기":"숨긴 수업"}</Button></div>
      {!lessons.length&&<p>{hidden?"숨긴 수업이 없습니다.":"아래에서 첫 수업을 만들어 보세요."}</p>}
      {lessons.map(l=><article key={l.id}>
        <div><h3>{l.title}</h3><p>{phase[l.phase]} · {l.competition==="solo"?`개인전 ${l.participants}명`:`모둠전 ${l.participants}모둠`} · AR 장소 {l.targets}개</p></div>
        <div className="button-row">{!hidden&&<>
          <Button className="primary" disabled={busy} onClick={()=>location.hash="g="+l.id+"&a=teacher"}>열기</Button>
          <Button variant="outline" disabled={busy} onClick={()=>void perform(async()=>{
            const r=await fetch("/api/game?id="+l.id,{headers:{Authorization:"Bearer teacher"}});
            const d=await r.json();if(!r.ok)throw Error(d.error);
            onClone(d.game,{id:l.id,token:"teacher"});
          })}>복제</Button></>}
          <Button variant="outline" disabled={busy} onClick={()=>void perform(()=>request({action:hidden?"restore":"hide",id:l.id}))}>{hidden?"복원":"목록에서 숨기기"}</Button>
        </div>
      </article>)}
    </>}
    <p className="note"><a href="/privacy" style={{textDecoration:"underline"}}>개인정보 처리방침</a></p>
  </section>;
}
