import { generateKeyPair, randomBytes, randomUUID, X509Certificate } from 'node:crypto';
import { readFile, writeFile, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import forge from 'node-forge';

const rsa=promisify(generateKeyPair);
const days=86400000;

async function keyPair(){
  const pem=await rsa('rsa',{modulusLength:2048,privateKeyEncoding:{type:'pkcs1',format:'pem'},
    publicKeyEncoding:{type:'spki',format:'pem'}});
  return {privateKey:forge.pki.privateKeyFromPem(pem.privateKey),publicKey:forge.pki.publicKeyFromPem(pem.publicKey)};
}

function certificate(name,publicKey,daysValid){
  const cert=forge.pki.createCertificate();
  cert.publicKey=publicKey;cert.serialNumber='01'+randomBytes(16).toString('hex');
  cert.validity.notBefore=new Date(Date.now()-days);cert.validity.notAfter=new Date(Date.now()+daysValid*days);
  // The brand contains "!", which is not valid in ASN.1 PrintableString.
  cert.setSubject([{name:'commonName',value:name,valueTagClass:forge.asn1.Type.UTF8}]);
  return cert;
}

export async function phoneCredentials(directory,host,create=false){
  const file=join(directory,'phone-https-table.json');
  for(const candidate of [file,join(directory,'phone-https-'+host+'.json')]){
    try{
      const saved=JSON.parse(await readFile(candidate,'utf8')),leaf=new X509Certificate(saved.cert);
      const stable=/^boardgame-[0-9a-f]{16}\.local$/.test(saved.dnsName) && leaf.checkHost(saved.dnsName);
      if((stable || leaf.checkIP(host)) && Date.parse(leaf.validTo)>Date.now())return saved;
    }catch(e){if(e.code!=='ENOENT')throw e;}
  }
  if(!create)return null;
  const [authority,server]=await Promise.all([keyPair(),keyPair()]);
  const root=certificate('tsoup! table '+host+' '+randomBytes(3).toString('hex'),authority.publicKey,390);
  root.setIssuer(root.subject.attributes);
  root.setExtensions([{name:'basicConstraints',cA:true,pathLenConstraint:0,critical:true},
    {name:'keyUsage',keyCertSign:true,critical:true},{name:'subjectKeyIdentifier'}]);
  root.sign(authority.privateKey,forge.md.sha256.create());
  const dnsName='boardgame-'+randomBytes(8).toString('hex')+'.local';
  const leaf=certificate(dnsName,server.publicKey,389);
  leaf.setIssuer(root.subject.attributes);
  leaf.setExtensions([{name:'basicConstraints',cA:false,critical:true},{name:'keyUsage',digitalSignature:true,keyEncipherment:true,critical:true},
    {name:'extKeyUsage',serverAuth:true},{name:'subjectAltName',altNames:[{type:7,ip:host},{type:2,value:dnsName}]},{name:'subjectKeyIdentifier'},
    {name:'authorityKeyIdentifier',keyIdentifier:root.generateSubjectKeyIdentifier().getBytes()}]);
  leaf.sign(authority.privateKey,forge.md.sha256.create());
  // Only the leaf key survives setup. No signing key is stored or served.
  const saved={dnsName,ca:forge.pki.certificateToPem(root),cert:forge.pki.certificateToPem(leaf),key:forge.pki.privateKeyToPem(server.privateKey)};
  const part=file+'.'+randomUUID()+'.tmp';
  try{await writeFile(part,JSON.stringify(saved),{flag:'wx',mode:0o600});await rename(part,file);}
  finally{await rm(part,{force:true});}
  return saved;
}
