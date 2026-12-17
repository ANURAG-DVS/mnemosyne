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
   assertThrows(Exception.class,()->provider.extract("Uses sqlite"));
   var external=new Extractor(json,"https://example.com/chat","","test",false);
   assertThrows(Exception.class,()->external.extract("Uses postgres"));
  }finally{server.stop(0);}
 }
}
