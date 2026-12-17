package local.mnemo;
import java.net.http.HttpResponse;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
final class Remote {
 static String body(HttpResponse<InputStream> response)throws java.io.IOException{
  try(var input=response.body()){
   byte[] bytes=input.readNBytes(100001);Api.check(bytes.length<=100000);return new String(bytes,StandardCharsets.UTF_8);
  }
 }
}

