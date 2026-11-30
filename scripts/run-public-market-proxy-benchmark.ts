import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { forecastSeries } from "../src/lib/forecasting";
type Row={ticker:string;period:string;adjusted_close:number};
const INPUT=".data/benchmark-public/bist-quarterly-adjusted-close.csv";
if(!existsSync(INPUT)){
  // Veri yerel ve git dışıdır; yoksa uydurma sonuç üretmeden net hata ver.
  console.error(JSON.stringify({ok:false,code:"input_missing",input:INPUT,message:"Benchmark girdisi yok. Önce çeyreklik gözlemleri indirin (docs/benchmark/README.md)."},null,2));
  process.exit(1);
}
const lines=readFileSync(INPUT,"utf8").trim().split(/\r?\n/);
const rows:Row[]=lines.slice(1).map(line=>{const [ticker,period,value]=line.split(",");return {ticker,period,adjusted_close:Number(value)};});
const periods=Array.from({length:11},(_,i)=>`${2024+Math.floor(i/4)}-Q${i%4+1}`);
const results:Array<Record<string,string|number>>=[];
for(const ticker of [...new Set(rows.map(r=>r.ticker))].sort()){const vals=periods.map(period=>rows.find(r=>r.ticker===ticker&&r.period===period)?.adjusted_close);if(vals.some(v=>v===undefined||!Number.isFinite(v)))continue;const v=vals as number[];const train=v.slice(0,8),actual=v.slice(8),f=forecastSeries(train,3);if(!f)continue;const pred=f.points.map(p=>p.value),err=actual.map((x,i)=>x-pred[i]),abs=err.map(Math.abs),mae=abs.reduce((a,b)=>a+b,0)/3,rmse=Math.sqrt(err.reduce((a,b)=>a+b*b,0)/3),mape=abs.reduce((a,e,i)=>a+e/Math.abs(actual[i]),0)/3*100,naive=actual.reduce((a,x)=>a+Math.abs(x-train[7]),0)/3;results.push({ticker,model:f.model,evidence:f.evidence,mae_try:+mae.toFixed(3),rmse_try:+rmse.toFixed(3),mape_pct:+mape.toFixed(2),naive_mae_try:+naive.toFixed(3),beats_naive:mae<naive?1:0});}
const summary={benchmark:"BIST quarterly adjusted-close proxy (not financial statements)",source:"Yahoo Finance chart data via yfinance; auto_adjust=true",train_periods:periods.slice(0,8),holdout_periods:periods.slice(8),tickers_tested:results.length,tickers_beating_naive:results.filter(r=>r.beats_naive===1).length,mean_mape_pct:+(results.reduce((a,r)=>a+Number(r.mape_pct),0)/Math.max(1,results.length)).toFixed(2),results};
writeFileSync(".data/benchmark-public/bist-proxy-benchmark-results.json",JSON.stringify(summary,null,2));console.log(JSON.stringify(summary,null,2));
