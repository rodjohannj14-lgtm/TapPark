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

## Web-Based User Registration

TapPark provides a web-based registration interface that allows new users to register their personal and vehicle information and associate an RFID card with their account.

The user accesses the TapPark registration page, which serves as the starting point of the registration process. The user provides the required information, including their full name, email address, vehicle plate number, and vehicle type.

<img width="1920" height="935" alt="Registration" src="https://github.com/user-attachments/assets/d9aece18-c0dc-43ed-b1f4-25363171e2ce" />

<img width="1920" height="937" alt="Screenshot 2026-12-18 095538" src="https://github.com/user-attachments/assets/fb43331d-670b-48f3-91b5-decfde0c9450" />

<img width="1920" height="932" alt="Screenshot 2026-12-18 095619" src="https://github.com/user-attachments/assets/987a8175-ffdd-4f09-b088-8c4e9d441e6a" />

<img width="1920" height="930" alt="Screenshot 2026-12-18 095639" src="https://github.com/user-attachments/assets/ec4e79bc-0d10-4c21-95f6-4d510cf1b0a1" />

The system creates a pending registration record after accepting the submitted information. The user can then proceed to RFID card assignment.

<img width="1920" height="926" alt="Screenshot 2026-12-18 095725" src="https://github.com/user-attachments/assets/37ca8716-78eb-4d91-8fb1-40f08aa92fcb" />

Once the RFID card has been successfully verified and assigned, the system confirms the registration. The card is now associated with the user's account and can be used for parking entry and exit transactions.

### Registration Process Summary

1. Access the registration page.
2. Enter personal and vehicle information.
3. Submit the registration form.
4. Create a pending registration record.
5. Scan the RFID card.
6. Verify and assign the RFID UID.
7. Confirm successful registration.

User information and RFID assignments are managed through Google Apps Script and stored in Google Sheets.

## Project Note
This project is developed for academic demonstration purposes. Parking payments are simulated and do not involve an actual payment gateway.
