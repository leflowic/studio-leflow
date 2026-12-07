#pragma once

#include <juce_core/juce_core.h>
#include <atomic>

// Two languages, English by default. The choice is asked on first start and
// saved in the settings ("lang" = "en" / "sr"); a header button switches it.
namespace i18n
{
    inline std::atomic<bool>& englishFlag()
    {
        static std::atomic<bool> flag { true };
        return flag;
    }
    inline bool english() { return englishFlag().load(); }
    inline void setEnglish (bool e) { englishFlag() = e; }

    // sources build with /utf-8; JUCE would read a plain const char* as Latin-1
    inline juce::String tr (const char* en, const char* sr) { return juce::String::fromUTF8 (english() ? en : sr); }
}

using i18n::tr;
