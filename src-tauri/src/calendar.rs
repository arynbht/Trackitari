//! Fetches the person's calendar from the services the app knows, and nothing else.
//!
//! Whoever has a calendar's address can read the calendar, so every error is a fixed sentence:
//! none is built from the address, the answer or the library's own message, which quotes it.

use reqwest::{Client, header, redirect};
use std::future::Future;
use std::time::Duration;
use tauri::Url;

const SERVICES: [&str; 4] = [
    "calendar.google.com",
    "outlook.live.com",
    "outlook.office.com",
    "outlook.office365.com",
];
/// Apple gives each person a server of their own under this name.
const APPLE: &str = ".icloud.com";
const WAIT: Duration = Duration::from_secs(20);
const LARGEST: usize = 5_000_000;
const REDIRECTS: usize = 3;

const NOT_A_SERVICE: &str = "That address isn't one from Google Calendar, Outlook or iCloud. Copy the secret address from your calendar's settings again.";
const NOT_A_CALENDAR: &str = "That address didn't give a calendar. Copy the secret address from your calendar's settings again.";
const REFUSED: &str = "The calendar service refused that address. Copy the secret address from your calendar's settings again.";
const TOO_OFTEN: &str =
    "The calendar service is getting too many requests. Wait a few minutes and try again.";
const SERVICE_FAILED: &str = "The calendar service has a problem just now. Try again later.";
const SENT_ELSEWHERE: &str = "The calendar service pointed somewhere the app doesn't trust. Copy the secret address from your calendar's settings again.";
const UNREACHABLE: &str =
    "The calendar service couldn't be reached. Check your internet connection and try again.";
const TOO_SLOW: &str = "The calendar service took too long to answer. Try again later.";
const TOO_BIG: &str = "This calendar is over 5 MB, which is too big to read.";

enum Answer {
    Sent(Vec<u8>),
    Moved(String),
    Refused(u16),
}

pub async fn read(address: &str) -> Result<String, String> {
    let address = checked(address)?;
    // Redirects are followed by hand, so that each one is checked before anything is sent to it.
    let client = Client::builder()
        .https_only(true)
        // Some services refuse a request that doesn't say what it is from.
        .user_agent("Trackitari")
        .redirect(redirect::Policy::none())
        .build()
        .map_err(|_| UNREACHABLE)?;
    Ok(fetched(address, WAIT, |next| get(client.clone(), next)).await?)
}

/// The address to fetch, if it is a secure one at a known service.
fn checked(address: &str) -> Result<Url, &'static str> {
    let address = address.trim();
    let secure = match address.split_once(':') {
        Some((scheme, rest)) if scheme.eq_ignore_ascii_case("webcal") => format!("https:{rest}"),
        _ => address.to_owned(),
    };
    let url = Url::parse(&secure).map_err(|_| NOT_A_SERVICE)?;
    let plain = url.scheme() == "https"
        && url.port().is_none()
        && url.username().is_empty()
        && url.password().is_none();
    let known = url.host_str().is_some_and(|host| {
        SERVICES.contains(&host) || (host.len() > APPLE.len() && host.ends_with(APPLE))
    });
    if plain && known {
        Ok(url)
    } else {
        Err(NOT_A_SERVICE)
    }
}

/// The calendar at an address, giving up when all of it together takes longer than `wait`.
async fn fetched<F, A>(address: Url, wait: Duration, fetch: F) -> Result<String, &'static str>
where
    F: Fn(Url) -> A,
    A: Future<Output = Result<Answer, &'static str>>,
{
    tokio::time::timeout(wait, follow(address, fetch))
        .await
        .unwrap_or(Err(TOO_SLOW))
}

async fn follow<F, A>(mut address: Url, fetch: F) -> Result<String, &'static str>
where
    F: Fn(Url) -> A,
    A: Future<Output = Result<Answer, &'static str>>,
{
    for _ in 0..=REDIRECTS {
        match fetch(address.clone()).await? {
            Answer::Sent(body) => return calendar_in(&body),
            Answer::Refused(status) => return Err(why_refused(status)),
            Answer::Moved(to) => address = redirected(&address, &to)?,
        }
    }
    Err(SENT_ELSEWHERE)
}

fn redirected(from: &Url, to: &str) -> Result<Url, &'static str> {
    let to = from.join(to).map_err(|_| SENT_ELSEWHERE)?;
    checked(to.as_str()).map_err(|_| SENT_ELSEWHERE)
}

fn why_refused(status: u16) -> &'static str {
    match status {
        429 => TOO_OFTEN,
        500.. => SERVICE_FAILED,
        _ => REFUSED,
    }
}

fn calendar_in(body: &[u8]) -> Result<String, &'static str> {
    let text = String::from_utf8_lossy(body);
    let text = text.strip_prefix('\u{feff}').unwrap_or(&text);
    if text.starts_with("BEGIN:VCALENDAR") {
        Ok(text.to_owned())
    } else {
        Err(NOT_A_CALENDAR)
    }
}

async fn get(client: Client, address: Url) -> Result<Answer, &'static str> {
    let mut response = client.get(address).send().await.map_err(|_| UNREACHABLE)?;
    let status = response.status();
    if status.is_redirection() {
        let to = response.headers().get(header::LOCATION);
        if let Some(to) = to.and_then(|to| to.to_str().ok()) {
            return Ok(Answer::Moved(to.to_owned()));
        }
    }
    if !status.is_success() {
        return Ok(Answer::Refused(status.as_u16()));
    }
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| UNREACHABLE)? {
        gather(&mut body, &chunk)?;
    }
    Ok(Answer::Sent(body))
}

fn gather(body: &mut Vec<u8>, chunk: &[u8]) -> Result<(), &'static str> {
    if body.len() + chunk.len() > LARGEST {
        return Err(TOO_BIG);
    }
    body.extend_from_slice(chunk);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex;
    use tauri::async_runtime::block_on;

    const ADDRESS: &str = "https://calendar.google.com/calendar/ical/pat%40example.com/private-k3y9d8f7/basic.ics?token=s3cretT0ken";
    const CALENDAR: &str = "BEGIN:VCALENDAR\r\nEND:VCALENDAR";

    /// Reads `ADDRESS` from a service that gives these answers in turn, and says what was asked for.
    fn ask(answers: Vec<Answer>) -> (Result<String, &'static str>, Vec<String>) {
        let answers = Mutex::new(answers.into_iter());
        let asked = Mutex::new(Vec::new());
        let read = block_on(fetched(
            Url::parse(ADDRESS).expect("address"),
            WAIT,
            |url| {
                asked.lock().expect("asked").push(url.to_string());
                let answer = answers.lock().expect("answers").next();
                async move { answer.ok_or(UNREACHABLE) }
            },
        ));
        (read, asked.into_inner().expect("asked"))
    }

    fn moved(to: &str) -> Answer {
        Answer::Moved(to.into())
    }

    fn sent(text: &str) -> Answer {
        Answer::Sent(text.as_bytes().to_vec())
    }

    #[test]
    fn the_calendar_services_addresses_are_taken() {
        for address in [
            ADDRESS,
            "https://outlook.live.com/owa/calendar/1/calendar.ics",
            "https://outlook.office.com/owa/calendar/1/calendar.ics",
            "https://outlook.office365.com/owa/calendar/1/calendar.ics",
            "https://p12-caldav.icloud.com/published/2/abc",
            "HTTPS://Calendar.Google.COM/calendar/ical/x/basic.ics",
            "  https://calendar.google.com/calendar/ical/x/basic.ics \n",
        ] {
            assert!(checked(address).is_ok(), "{address}");
        }
    }

    #[test]
    fn a_webcal_address_is_fetched_securely() {
        for address in [
            "webcal://p12-caldav.icloud.com/published/2/abc",
            "WebCal://p12-caldav.icloud.com/published/2/abc",
        ] {
            assert_eq!(
                checked(address).map(String::from),
                Ok("https://p12-caldav.icloud.com/published/2/abc".into())
            );
        }
    }

    #[test]
    fn every_other_address_is_refused() {
        for address in [
            "http://calendar.google.com/basic.ics",
            "ftp://calendar.google.com/basic.ics",
            "file:///etc/passwd",
            "https://example.com/basic.ics",
            "https://127.0.0.1/basic.ics",
            "https://[::1]/basic.ics",
            "https://calendar.google.com:8443/basic.ics",
            "webcal://calendar.google.com:80/basic.ics",
            "https://pat@calendar.google.com/basic.ics",
            "https://pat:word@calendar.google.com/basic.ics",
            "https://:word@calendar.google.com/basic.ics",
            "https://calendar.google.com@example.com/basic.ics",
            "https://example.com\\@calendar.google.com/basic.ics",
            "https://calendar.google.com.example.com/basic.ics",
            "https://mycalendar.google.com/basic.ics",
            "https://calendar.google.co/basic.ics",
            "https://calendar.g\u{43e}ogle.com/basic.ics",
            "https://icloud.com/basic.ics",
            "https://.icloud.com/basic.ics",
            "https://evilicloud.com/basic.ics",
            "https://icloud.com.example.com/basic.ics",
            "https://example.com/.icloud.com",
            "calendar.google.com/basic.ics",
            "",
        ] {
            assert_eq!(checked(address), Err(NOT_A_SERVICE), "{address}");
            assert_eq!(
                block_on(read(address)),
                Err(NOT_A_SERVICE.into()),
                "{address}"
            );
        }
    }

    #[test]
    fn a_calendar_is_given_as_it_was_sent() {
        assert_eq!(ask(vec![sent(CALENDAR)]).0, Ok(CALENDAR.into()));
        let marked = format!("\u{feff}{CALENDAR}");
        assert_eq!(ask(vec![sent(&marked)]).0, Ok(CALENDAR.into()));
    }

    #[test]
    fn up_to_three_moves_within_the_services_are_followed() {
        let (read, asked) = ask(vec![
            moved("/second"),
            moved("https://p12-caldav.icloud.com/third"),
            moved("webcal://outlook.live.com/fourth"),
            sent(CALENDAR),
        ]);
        assert_eq!(read, Ok(CALENDAR.into()));
        assert_eq!(
            asked[1..],
            [
                "https://calendar.google.com/second",
                "https://p12-caldav.icloud.com/third",
                "https://outlook.live.com/fourth",
            ]
        );
    }

    #[test]
    fn a_fourth_move_is_not_followed() {
        let moves = (0..4).map(|_| moved("/again")).chain([sent(CALENDAR)]);
        let (read, asked) = ask(moves.collect());
        assert_eq!(read, Err(SENT_ELSEWHERE));
        assert_eq!(asked.len(), 4);
    }

    #[test]
    fn a_move_to_anywhere_else_is_never_asked_for() {
        for to in [
            "https://example.com/basic.ics",
            "http://calendar.google.com/basic.ics",
            "//example.com/basic.ics",
            "https://calendar.google.com:8443/basic.ics",
            "https://pat@calendar.google.com/basic.ics",
            "https://[",
        ] {
            let (read, asked) = ask(vec![moved(to), sent(CALENDAR)]);
            assert_eq!(read, Err(SENT_ELSEWHERE), "{to}");
            assert_eq!(asked.len(), 1, "{to}");
        }
    }

    #[test]
    fn a_service_that_never_answers_is_given_up_on() {
        assert_eq!(WAIT, Duration::from_secs(20));
        let read = block_on(fetched(
            Url::parse(ADDRESS).expect("address"),
            Duration::from_millis(20),
            |_| std::future::pending(),
        ));
        assert_eq!(read, Err(TOO_SLOW));
    }

    #[test]
    fn the_wait_covers_every_move_together() {
        let read = block_on(fetched(
            Url::parse(ADDRESS).expect("address"),
            Duration::from_millis(500),
            |_| async {
                tokio::time::sleep(Duration::from_millis(200)).await;
                Ok(moved("/again"))
            },
        ));
        assert_eq!(read, Err(TOO_SLOW));
    }

    #[test]
    fn a_calendar_stops_being_read_past_5_mb() {
        let mut body = vec![0; LARGEST - 1];
        assert_eq!(gather(&mut body, &[0]), Ok(()));
        assert_eq!(gather(&mut body, &[0]), Err(TOO_BIG));
        assert_eq!(body.len(), 5_000_000);
    }

    #[test]
    fn an_answer_that_is_no_calendar_says_to_copy_the_address_again() {
        for text in ["<!DOCTYPE html><p>Sign in</p>", "", " BEGIN:VCALENDAR"] {
            assert_eq!(ask(vec![sent(text)]).0, Err(NOT_A_CALENDAR), "{text}");
        }
        assert!(NOT_A_CALENDAR.contains("Copy the secret address"));
    }

    #[test]
    fn a_refusal_from_the_service_says_what_to_do() {
        for (status, said) in [
            (301, REFUSED),
            (401, REFUSED),
            (403, REFUSED),
            (404, REFUSED),
            (410, REFUSED),
            (429, TOO_OFTEN),
            (500, SERVICE_FAILED),
            (503, SERVICE_FAILED),
        ] {
            assert_eq!(ask(vec![Answer::Refused(status)]).0, Err(said), "{status}");
        }
        assert!(REFUSED.contains("Copy the secret address"));
    }

    #[test]
    fn no_error_repeats_any_of_the_address() {
        // Nothing listens on this port, so the connection itself fails, without leaving the computer.
        let unreachable = Url::parse(&ADDRESS.replace("calendar.google.com", "127.0.0.1:1"));
        let failed = block_on(get(Client::new(), unreachable.expect("address")));
        assert_eq!(failed.err(), Some(UNREACHABLE));

        let parts = [
            "://",
            "127.0.0.1",
            "calendar.google.com",
            "/calendar",
            "ical",
            "pat%40example.com",
            "private-k3y9d8f7",
            "basic.ics",
            "token",
            "s3cretT0ken",
        ];
        for said in [
            NOT_A_SERVICE,
            NOT_A_CALENDAR,
            REFUSED,
            TOO_OFTEN,
            SERVICE_FAILED,
            SENT_ELSEWHERE,
            UNREACHABLE,
            TOO_SLOW,
            TOO_BIG,
        ] {
            assert!(said.ends_with('.'), "{said}");
            for part in parts {
                assert!(!said.contains(part), "{part} is in: {said}");
            }
        }
    }
}
