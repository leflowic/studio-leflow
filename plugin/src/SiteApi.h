#pragma once

#include <juce_core/juce_core.h>
#include "Device.h"

#ifndef FLOWLINE_VERSION
 #define FLOWLINE_VERSION "0.0.0" // normally set by CMake from project(VERSION) in CMakeLists.txt
#endif

// Talks to studioleflow.com's REST API with the user's site account:
//   POST /api/login            username/email + password -> JWT (same login as the site)
//   GET  /api/live/me          account + Flowline licence (until, days left, trial)
//   POST /api/live/trial       starts the one-time free trial (one per account and per computer)
//   POST /api/live/device      moves the licence to this computer (once per 30 days)
// Every request carries X-Flowline-Device (device::id()): the licence works on one computer.
//   GET  /api/users/search?q=  find the site users who may listen
// Blocking calls: run them off the message thread.
struct SiteUser
{
    int id = 0;
    juce::String username;
};

struct LicenseInfo
{
    bool active = false;
    juce::String until; // ISO date, empty = never had one
    int daysLeft = 0;
    int minutesLeft = 0;
    bool trial = false;          // the current (or expired) licence is the free trial
    bool trialAvailable = false; // never had a trial or a licence: can start one
    int trialMinutes = 60;
};

struct DeviceInfo
{
    juce::String state;           // "none" (not bound yet), "this", "other"
    bool canMove = true;
    bool trialLocked = false;     // a running free trial can't leave the computer it started on
    juce::String moveAvailableAt; // ISO date when state is "other" and a move isn't allowed yet
};

namespace SiteApi
{
    struct Response
    {
        bool reached = false; // false: no internet / server down
        int status = 0;
        juce::var json;

        bool ok() const { return reached && status >= 200 && status < 300; }
        juce::String errorText() const; // Serbian, ready for the UI
    };

    Response request (const juce::String& server, const juce::String& method, const juce::String& path,
                      const juce::String& token, const juce::var& body = {});

    Response login (const juce::String& server, const juce::String& username, const juce::String& password);
    Response me (const juce::String& server, const juce::String& token);
    Response searchUsers (const juce::String& server, const juce::String& token, const juce::String& query);
    Response startTrial (const juce::String& server, const juce::String& token); // -> { license, device }
    Response moveDevice (const juce::String& server, const juce::String& token); // -> { license, device }

    LicenseInfo parseLicense (const juce::var& meJson);
    DeviceInfo parseDevice (const juce::var& meJson);
    juce::String describeLicense (const LicenseInfo&); // "Licenca važi do 7. 1. 2027. - još 31 dan"

    // The login token is kept encrypted for the Windows user (DPAPI), not as plain text.
    juce::String protect (const juce::String& secret);
    juce::String unprotect (const juce::String& stored);
}
