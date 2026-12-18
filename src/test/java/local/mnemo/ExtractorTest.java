package local.mnemo;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.Test;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
class ExtractorTest {
 @Test void providerRequiresExactEvidenceAndNeverVerifiesClaims() throws Exception {
  var json=new ObjectMapper();
  var server=HttpServer.create(new InetSocketAddress("127.0.0.1",0),0);
  server.createContext("/chat",ex->{
   ex.getRequestBody().readAllBytes();
   String claims="{\"claims\":[{\"summary\":\"Uses postgres\",\"detail\":\"Uses postgres\",\"category\":\"FACT\",\"confidence\":1,\"quote\":\"Uses postgres\"}]}";
   byte[] body=json.writeValueAsBytes(Map.of("choices",List.of(Map.of("message",Map.of("content",claims)))));
   ex.sendResponseHeaders(200,body.length);ex.getResponseBody().write(body);ex.close();
  });
  server.start();
  try{
   var provider=new Extractor(json,"http://127.0.0.1:"+server.getAddress().getPort()+"/chat","","test",false);
   assertEquals(.8,provider.extract("Uses postgres").getFirst().confidence());
   // When model output quotes text not present in evidence, it is rejected and a deterministic evidence-backed fallback is used.
   var fallback=provider.extract("DECISION: Use sqlite for local cache.");
   assertEquals(1,fallback.size());
   assertEquals(Knowledge.Category.DECISION,fallback.getFirst().category());
   assertEquals("DECISION: Use sqlite for local cache.",fallback.getFirst().quote());
   assertTrue("DECISION: Use sqlite for local cache.".contains(fallback.getFirst().quote()));
   var external=new Extractor(json,"https://example.com/chat","","test",false);
   assertThrows(Exception.class,()->external.extract("Uses postgres"));
  }finally{server.stop(0);}
 }
}
