package cn.neu.portal.desktop

import android.security.NetworkSecurityPolicy
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

/** Checks Android's installed policy, independently of intercepted WebView fixtures. */
@RunWith(AndroidJUnit4::class)
class NetworkPolicyTest {
    @Test fun legacyCatalogHostsRemainAvailableWithoutAllowingIdentityDowngrades() {
        val policy = NetworkSecurityPolicy.getInstance()
        for (host in listOf("jwxt.neu.edu.cn", "ipgw.neu.edu.cn", "www.icourse163.org",
            "mooc1.chaoxing.com", "www.moe.gov.cn", "www.most.gov.cn", "www.nsfc.gov.cn",
            "www.scholar.edu.cn", "210.30.206.130", "219.216.96.91", "210.30.202.96",
            "219.216.96.64", "210.30.202.99", "210.30.206.223", "219.216.96.4", "210.30.200.57")) {
            assertTrue("legacy catalog HTTP is allowed for $host", policy.isCleartextTrafficPermitted(host))
        }
        for (host in listOf("pass.neu.edu.cn", "personal.neu.edu.cn", "webvpn.neu.edu.cn",
            "sub.pass.neu.edu.cn", "example.com", "neu.edu.cn.evil.example", "192.0.2.1")) {
            assertFalse("HTTP is denied for $host", policy.isCleartextTrafficPermitted(host))
        }
        for (host in listOf("tauri.localhost", "localhost", "127.0.0.1")) {
            assertTrue("local asset/development origin is allowed for $host", policy.isCleartextTrafficPermitted(host))
        }
    }
}
