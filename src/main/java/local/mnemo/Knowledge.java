package local.mnemo;
import java.util.*;
import java.util.regex.*;
import java.nio.charset.StandardCharsets;
import java.security.*;
import static java.util.Objects.requireNonNullElse;
final class Knowledge {
 enum Category {FACT,DECISION,ERROR,FIX,PREFERENCE,CONVENTION,ARCHITECTURE,DEPENDENCY,API_CONTRACT,TODO,WARNING,REJECTED_APPROACH}
 static final Pattern PRIVATE=Pattern.compile("(?is)-----BEGIN [^-]*PRIVATE KEY-----.*?(?:-----END [^-]*PRIVATE KEY-----|\\z)|\\b[a-z][\\w+.-]*://[^\\s/@]+:[^\\s/@]+@|(?:authorization|[\\w.-]*(?:password|passwd|secret|api[_-]?key|token|credential|private_key)[\\w.-]*)[\"']?\\s*[:=]\\s*(?:bearer\\s+|basic\\s+)?(?:\"[^\"]*\"|'[^']*'|[^\\s,;]+)|(?:bearer|basic)\\s+[\\w+/=.-]+|(?:sk-|gh[pousr]_|github_pat_|AKIA|AIza|xox[baprs]-)[\\w-]{8,}|eyJ[\\w-]+\\.[\\w-]+\\.[\\w-]+|[\\w.+-]+@[\\w.-]+\\.[a-z]{2,}|\\b\\d{3}-\\d{2}-\\d{4}\\b|(?<!\\w)\\+?\\d[ ()-]*+(?:\\d[ ()-]*+){9,14}(?!\\w)|/(?:Users|home)/[^/\\s]+");
 static String clean(String s){s=requireNonNullElse(s,"");if(s.length()>65536)throw new IllegalArgumentException();s=s.replaceAll("\\b(?:glpat-[A-Za-z0-9_-]{12,}|(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{12,}|[A-Z]{5}[0-9]{4}[A-Z])\\b|\\b[0-9]{4} [0-9]{4} [0-9]{4}\\b","[REDACTED]");return PRIVATE.matcher(s.replace("\0","")).replaceAll("[REDACTED]");}
 static String hash(String s){try{return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(s.getBytes(StandardCharsets.UTF_8)));}catch(Exception e){throw new IllegalStateException();}}
 static String fingerprint(String s){return hash(s.toLowerCase(Locale.ROOT).replaceAll("(?i)\\d{4}-\\d\\d-\\d\\d[t ][\\d:.+-]+z?|[a-f0-9-]{12,}|0x[\\da-f]+|\\d+","#").replaceAll("\\s+"," ").trim());}
 static Category classify(String s){
  String prefix=s.split(":",2)[0].strip().toUpperCase(Locale.ROOT);
  try{return Category.valueOf(prefix);}catch(Exception ignored){}
  return s.matches("(?is).*(exception|failed|error:|traceback).*")?Category.ERROR:Category.FACT;
 }
 // Small offline concept index. Shared terms supplement lexical features.
 static final String[] groups={"auth login authentication identity credentials","storage database persistence postgres postgresql db","cache caching redis memoization","timeout deadline latency slow","crash failure exception error failed","retry retries backoff reconnect","testing junit tests test","queue broker kafka messaging","deploy deployment release rollout","encrypt encryption cipher tls","dependencies dependency package library","remove delete purge deletion","concurrent parallel concurrency threads","logs observability monitoring telemetry","endpoint api route contract","permission forbidden denied access","limit quota throttle throttling","session cookie cookies","architecture design structure","rollback revert undo"};
 static String vector(String s){
  float[] v=new float[384];v[383]=0.001f;
  for(String word:s.toLowerCase(Locale.ROOT).split("[^\\p{L}\\p{N}]+")){
   if(word.length()<2)continue;
   v[32+Math.floorMod(word.hashCode(),351)]+=1;
   for(int i=0;i<groups.length;i++)if((" "+groups[i]+" ").contains(" "+word+" "))v[i]+=1.6f;
  }return Arrays.toString(v);
 }
}
