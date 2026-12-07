#include "SiteApi.h"
#include "I18n.h"

#if JUCE_WINDOWS
 #include <windows.h>
 #include <dpapi.h>
 #pragma comment(lib, "crypt32.lib")
#endif

namespace SiteApi
{
    static juce::String baseUrl (juce::String server)
    {
        server = server.trim();
        if (server.isEmpty())
            server = "https://studioleflow.com";
        while (server.endsWith ("/"))
            server = server.dropLastCharacters (1);
        return server;
    }

    juce::String Response::errorText() const
    {
        if (! reached)
            return tr ("Can't reach the server. Check your internet connection.", "Server nije dostupan. Proverite internet vezu.");
        if (! i18n::english())
            if (auto* o = json.getDynamicObject())
                if (o->hasProperty ("error") && json["error"].toString().isNotEmpty())
                    return json["error"].toString(); // the site already sends friendly Serbian messages
        if (status == 401)
            return tr ("Sign-in failed. Check your email or username and password.", "Prijava nije uspela.");
        if (status == 403)
            return tr ("This account can't sign in here yet. Confirm your email on the site, or contact the studio.", "Prijava nije uspela.");
        if (status == 429)
            return tr ("Too many attempts. Wait a little and try again.", "Previše pokušaja. Sačekajte malo pa pokušajte ponovo.");
        return tr ("Server error. Please try again.", "Greška na serveru. Pokušajte ponovo.");
    }

    Response request (const juce::String& server, const juce::String& method, const juce::String& path,
                      const juce::String& token, const juce::var& body)
    {
        Response r;
        auto url = juce::URL (baseUrl (server) + path);
        const bool post = method != "GET";
        if (post)
            url = url.withPOSTData (juce::JSON::toString (body.isVoid() ? juce::var (new juce::DynamicObject()) : body, true));

        juce::String headers = "Accept: application/json\r\n";
        if (post)
            headers << "Content-Type: application/json\r\n";
        if (token.isNotEmpty())
            headers << "Authorization: Bearer " << token << "\r\n";
        headers << "X-Flowline-Device: " << device::id() << "\r\n";
        headers << "X-Flowline-Version: " << FLOWLINE_VERSION << "\r\n";
        if (const auto hw = device::hardware(); hw.isNotEmpty())
            headers << "X-Flowline-Hw: " << hw << "\r\n";

        juce::WebInputStream stream (url, post);
        stream.withExtraHeaders (headers).withConnectionTimeout (10000);
        if (post && method != "POST")
            stream.withCustomRequestCommand (method);

        if (! stream.connect (nullptr))
            return r;
        r.reached = true;
        r.status = stream.getStatusCode();
        r.json = juce::JSON::parse (stream.readEntireStreamAsString());
        return r;
    }

    Response login (const juce::String& server, const juce::String& username, const juce::String& password)
    {
        auto* body = new juce::DynamicObject();
        body->setProperty ("username", username.trim());
        body->setProperty ("password", password);
        body->setProperty ("rememberMe", true);
        return request (server, "POST", "/api/login", {}, juce::var (body));
    }

    Response me (const juce::String& server, const juce::String& token)
    {
        return request (server, "GET", "/api/live/me", token);
    }

    Response startTrial (const juce::String& server, const juce::String& token)
    {
        return request (server, "POST", "/api/live/trial", token, juce::var (new juce::DynamicObject()));
    }

    Response moveDevice (const juce::String& server, const juce::String& token)
    {
        return request (server, "POST", "/api/live/device", token, juce::var (new juce::DynamicObject()));
    }

    DeviceInfo parseDevice (const juce::var& meJson)
    {
        DeviceInfo d;
        const auto v = meJson["device"];
        d.state = v["state"].toString();
        d.canMove = v.hasProperty ("canMove") ? (bool) v["canMove"] : true;
        d.trialLocked = (bool) v["trialLocked"];
        d.moveAvailableAt = v["moveAvailableAt"].isString() ? v["moveAvailableAt"].toString() : juce::String();
        return d;
    }

    Response searchUsers (const juce::String& server, const juce::String& token, const juce::String& query)
    {
        return request (server, "GET", "/api/users/search?q=" + juce::URL::addEscapeChars (query.trim(), true), token);
    }

    LicenseInfo parseLicense (const juce::var& meJson)
    {
        LicenseInfo l;
        const auto lic = meJson["license"];
        l.active = (bool) lic["active"];
        l.until = lic["until"].isString() ? lic["until"].toString() : juce::String();
        l.daysLeft = (int) lic["daysLeft"];
        l.trial = (bool) lic["trial"];
        l.trialAvailable = (bool) lic["trialAvailable"];
        l.minutesLeft = (int) lic["minutesLeft"];
        if (lic.hasProperty ("trialMinutes"))
            l.trialMinutes = (int) lic["trialMinutes"];
        return l;
    }

    static juce::String daysPhrase (int n)
    {
        const bool singular = n % 10 == 1 && n % 100 != 11; // 1, 21, 31 dan; ostalo dana
        return juce::String (n) + (singular ? " dan" : " dana");
    }

    juce::String describeLicense (const LicenseInfo& l)
    {
        if (l.trialAvailable)
            return tr ("No licence yet. Try it free for an hour.", "Nemate licencu. Probajte besplatno sat vremena.");
        if (l.trial && l.until.isNotEmpty())
        {
            // an hour long: show the clock time and the minutes left, counted here so it ticks down
            const auto end = juce::Time::fromISO8601 (l.until);
            const auto left = (int) std::ceil ((double) (end.toMilliseconds() - juce::Time::currentTimeMillis()) / 60000.0);
            const auto clock = end.formatted ("%H:%M");
            if (left <= 0)
                return tr ("Your free trial has ended. Get a licence at studioleflow.com/flowline.",
                           "Probni period je istekao. Licenca: studioleflow.com/flowline");
            return tr ("Free trial until ", "Probni period do ") + clock + tr (" - ", " - još ") + juce::String (left) + tr (" min left", " min");
        }
        if (l.until.isEmpty())
            return tr ("This account has no Flowline licence. Contact the studio.", "Ovaj nalog nema licencu za Flowline. Javite se studiju.");
        const auto t = juce::Time::fromISO8601 (l.until);
        if (i18n::english())
        {
            const auto day = juce::String (t.getDayOfMonth()) + " " + t.getMonthName (true) + " " + juce::String (t.getYear());
            if (! l.active)
                return l.trial ? "Free trial ended on " + day + ". Get a licence at studioleflow.com/flowline."
                               : "Licence expired on " + day + ". Contact the studio to renew.";
            const int n = juce::jmax (1, l.daysLeft);
            return juce::String (l.trial ? "Free trial until " : "Licence valid until ") + day + " - " + juce::String (n) + (n == 1 ? " day left" : " days left");
        }
        const auto date = juce::String (t.getDayOfMonth()) + ". " + juce::String (t.getMonth() + 1) + ". " + juce::String (t.getYear()) + ".";
        if (! l.active)
            return l.trial ? juce::String::fromUTF8 ("Probni period je istekao ") + date + " Licenca: studioleflow.com/flowline"
                           : "Licenca je istekla " + date + juce::String::fromUTF8 (" Javite se studiju za produženje.");
        return juce::String::fromUTF8 (l.trial ? "Probni period do " : "Licenca važi do ") + date + juce::String::fromUTF8 (" - još ") + daysPhrase (juce::jmax (1, l.daysLeft));
    }

    juce::String protect (const juce::String& secret)
    {
        if (secret.isEmpty())
            return {};
       #if JUCE_WINDOWS
        const auto utf8 = secret.toStdString();
        DATA_BLOB in { (DWORD) utf8.size(), (BYTE*) utf8.data() };
        DATA_BLOB out {};
        if (! CryptProtectData (&in, L"Flowline", nullptr, nullptr, nullptr, CRYPTPROTECT_UI_FORBIDDEN, &out))
            return {};
        auto encoded = "dpapi:" + juce::Base64::toBase64 (out.pbData, out.cbData);
        LocalFree (out.pbData);
        return encoded;
       #else
        return secret;
       #endif
    }

    juce::String unprotect (const juce::String& stored)
    {
       #if JUCE_WINDOWS
        if (! stored.startsWith ("dpapi:"))
            return {};
        juce::MemoryOutputStream raw;
        if (! juce::Base64::convertFromBase64 (raw, stored.substring (6)))
            return {};
        DATA_BLOB in { (DWORD) raw.getDataSize(), (BYTE*) raw.getData() };
        DATA_BLOB out {};
        if (! CryptUnprotectData (&in, nullptr, nullptr, nullptr, nullptr, CRYPTPROTECT_UI_FORBIDDEN, &out))
            return {};
        auto text = juce::String::fromUTF8 ((const char*) out.pbData, (int) out.cbData);
        LocalFree (out.pbData);
        return text;
       #else
        return stored;
       #endif
    }
}
