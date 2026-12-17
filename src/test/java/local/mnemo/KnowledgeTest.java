package local.mnemo;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
class KnowledgeTest {
 @Test void secrets(){for(String s:new String[]{"password=private","Authorization: Bearer private","hello@company.com","sk-1234567890"})assertTrue(Knowledge.clean(s).contains("[REDACTED]"));}
 @Test void fingerprints(){assertEquals(Knowledge.fingerprint("Error file.java:12 id 123"),Knowledge.fingerprint("Error file.java:42 id 456"));}
 @Test void dimensions(){assertEquals(384,Knowledge.vector("database").split(",").length);}
}
