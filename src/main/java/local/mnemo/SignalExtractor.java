package local.mnemo;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.Locale;
import java.util.regex.Pattern;

/** The delivery worker and HTTP ingestion use the same recognition and normalization rules. */
final class SignalExtractor {
 static final ObjectMapper JSON=new ObjectMapper();
 static final com.fasterxml.jackson.databind.JsonNode FIELDS;
 static final Pattern ERROR,INVARIANT,PASSED,VOLATILE;
 static {
  try(var input=SignalExtractor.class.getResourceAsStream("/schemas/signals.json")){
   var rules=JSON.readTree(input);FIELDS=JSON.readTree(SignalExtractor.class.getResource("/schemas/durability.json"));
   ERROR=pattern(rules.get("error").asText());INVARIANT=pattern(rules.get("invariant").asText());
   PASSED=pattern(rules.get("passed").asText());VOLATILE=pattern(rules.get("volatile").asText());
  }catch(Exception e){throw new ExceptionInInitializerError(e);}
 }
 static String fields(Knowledge.Category category,String payload){
  var schema=FIELDS.path(category.name());if(schema.isMissingNode())return "{}";
  String text=payload.replaceFirst("(?i)^"+category.name()+":\\s*","");
  var out=JSON.createObjectNode();
  if(!text.startsWith("{")){if(category==Knowledge.Category.INVARIANT)out.put("rule",text);return out.toString();}
  com.fasterxml.jackson.databind.JsonNode obj;
  try{obj=JSON.readTree(text);}catch(Exception ignored){return "{}";}
  if(!obj.isObject()||!java.util.stream.StreamSupport.stream(schema.properties().spliterator(),false).anyMatch(e->obj.has(e.getKey())))return "{}";
  schema.fields().forEachRemaining(field->{
   var value=obj.path(field.getKey());
   if(field.getValue().asText().equals("array")){Api.check(value.isArray());value.forEach(v->Api.check(v.isTextual()));}
   else Api.check(value.isTextual()||field.getValue().asText().equals("nullable")&&value.isNull());
   out.set(field.getKey(),value);
  });
  return out.toString();
 }
 private static Pattern pattern(String source){return Pattern.compile(source,Pattern.CASE_INSENSITIVE|Pattern.MULTILINE);}
 static String fingerprint(String text){return Knowledge.hash(VOLATILE.matcher(text.toLowerCase(Locale.ROOT)).replaceAll("#").replaceAll("\\s+"," ").trim());}
}
