package local.mnemo;
import org.springframework.web.bind.annotation.*;
import org.springframework.http.HttpStatus;
import java.util.Map;
@RestControllerAdvice
class Errors {
 @ExceptionHandler({IllegalArgumentException.class,org.springframework.http.converter.HttpMessageNotReadableException.class,org.springframework.dao.DataIntegrityViolationException.class})
 @ResponseStatus(HttpStatus.BAD_REQUEST) Map<String,String> invalid(){return Map.of("error","Invalid request");}
}

