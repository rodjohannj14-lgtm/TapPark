# TapPark
### Automated RFID Parking Management and Billing System

TapPark is an automated parking management system that integrates RFID identification, infrared vehicle detection, automated parking fee calculation, and cloud-based transaction management.

## Features
- Web-based user registration
- RFID-based vehicle identification
- Separate entry and exit RFID readers
- IR-based vehicle detection
- Real-time parking occupancy monitoring
- Automatic parking fee calculation
- Google Sheets transaction recording
- Email notifications and electronic receipts
- Transaction retry mechanism for failed uploads

## Technologies Used
- ESP32
- Arduino IDE / C++
- MFRC522 RFID modules
- Infrared sensors
- 16×2 I2C LCD
- Google Apps Script
- Google Sheets
- Gmail
- HTML and CSS
- Wi-Fi and HTTPS

## Repository Structure
- `Arduino/` – ESP32 firmware
- `Google-Apps-Script/` – Backend API and Google integration
- `Registration-Page/` – Web registration interface

## Installation and Configuration
1. Install the required Arduino libraries.
2. Configure the ESP32 Wi-Fi credentials.
3. Deploy the Google Apps Script as a web application.
4. Configure the spreadsheet ID and API token in Script Properties.
5. Configure the Apps Script URL and API token in the ESP32 code.
6. Upload the firmware to the ESP32.
7. Open the deployed registration page to register users.

## Project Note
This project is developed for academic demonstration purposes. Parking payments are simulated and do not involve an actual payment gateway.
