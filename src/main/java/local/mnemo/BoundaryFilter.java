package local.mnemo;
import jakarta.servlet.*;
import jakarta.servlet.http.*;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;
import java.io.*;
import java.util.concurrent.*;
@Component
class BoundaryFilter extends OncePerRequestFilter {
 static final int LIMIT=1048576;
 record Window(long minute,int count){}
 final ConcurrentHashMap<String,Window> rates=new ConcurrentHashMap<>();
 @Override protected void doFilterInternal(HttpServletRequest request,HttpServletResponse response,FilterChain chain)throws ServletException,IOException{
  response.setHeader("X-Content-Type-Options","nosniff");response.setHeader("Referrer-Policy","no-referrer");
  response.setHeader("Content-Security-Policy","default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; frame-ancestors 'none'");
  if(!request.getRequestURI().startsWith("/api/")){chain.doFilter(request,response);return;}
  String auth=request.getHeader("Authorization");
  if(auth==null||!auth.startsWith("Bearer ")||auth.length()>4096){response.sendError(401);return;}
  long minute=System.currentTimeMillis()/60000;
  rates.entrySet().removeIf(e->e.getValue().minute<minute-1);
  String identity=Knowledge.hash(auth);
  if(rates.size()>=1024&&!rates.containsKey(identity)){response.sendError(429);return;}
  var usage=rates.compute(identity,(k,v)->v==null||v.minute!=minute?new Window(minute,1):new Window(minute,v.count+1));
  if(usage.count>600){response.setHeader("Retry-After","60");response.sendError(429);return;}
  if(request.getContentLengthLong()>LIMIT){response.sendError(413);return;}
  byte[] bytes=request.getInputStream().readNBytes(LIMIT+1);
  if(bytes.length>LIMIT){response.sendError(413);return;}
  var wrapped=new HttpServletRequestWrapper(request){
   public ServletInputStream getInputStream(){
    var input=new ByteArrayInputStream(bytes);
    return new ServletInputStream(){
     public int read(){return input.read();}
     public int read(byte[] b,int off,int len){return input.read(b,off,len);}
     public boolean isFinished(){return input.available()==0;}
     public boolean isReady(){return true;}
     public void setReadListener(ReadListener listener){throw new UnsupportedOperationException();}
    };
   }
   public BufferedReader getReader(){return new BufferedReader(new InputStreamReader(getInputStream(),java.nio.charset.StandardCharsets.UTF_8));}
  };
  chain.doFilter(wrapped,response);
 }
}

