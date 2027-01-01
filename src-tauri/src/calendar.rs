//! Fetches the person's calendar from the services the app knows, and nothing else.

pub async fn read(_address: &str) -> Result<String, String> {
    Err("Calendars can't be read yet.".into())
}
