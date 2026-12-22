import {execFileSync} from 'node:child_process'
import {X509Certificate} from 'node:crypto'
import {existsSync,readFileSync,mkdirSync,writeFileSync,chmodSync} from 'node:fs'
import {homedir} from 'node:os'
import {isIPv4} from 'node:net'
import {join} from 'node:path'
import {gateway} from './gateway.mjs'

process.umask(0o077)
const ip=execFileSync('tailscale',['ip','-4'],{encoding:'utf8'}).trim()
if(!isIPv4(ip)||!ip.startsWith('100.')||+ip.split('.')[1]<64||+ip.split('.')[1]>127)
  throw new Error('Tailscale IPv4 が利用できません。')
const dir=join(homedir(),'.config','xangi-rayneo-wss',ip)
mkdirSync(dir,{recursive:true,mode:0o700})
chmodSync(dir,0o700)
const certFile=join(dir,'cert.pem'),keyFile=join(dir,'key.pem')
if(!existsSync(certFile)&&!existsSync(keyFile)){
  execFileSync('openssl',['req','-x509','-newkey','ec','-pkeyopt','ec_paramgen_curve:P-256','-nodes',
    '-sha256','-days','365','-keyout',keyFile,'-out',certFile,'-subj','/CN=xangi RayNeo',
    '-addext','subjectAltName=IP:'+ip],{stdio:'ignore'})
}
const cert=readFileSync(certFile),key=readFileSync(keyFile)
const x509=new X509Certificate(cert)
if(!x509.checkIP(ip)||Date.parse(x509.validTo)<=Date.now())throw new Error('証明書を更新してください。')
const pairing='wss://'+ip+':7443/xangi '+x509.fingerprint256.replaceAll(':','').toLowerCase()
const server=gateway({cert,key})
server.on('error',e=>{console.error('WSS を開始できません。',e.code);process.exitCode=1})
server.listen(7443,ip,()=>{
  writeFileSync(join(dir,'pairing.txt'),pairing+'\n',{mode:0o600})
  console.log('Park → xangi-rayneoio → 設定 → 接続先に、次の1行を貼り付けます。')
  console.log(pairing)
  console.log('有効期限 (GMT)  '+x509.validTo)
})
